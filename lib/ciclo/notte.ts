import fs from 'node:fs'
import path from 'node:path'
import type { Client } from '@libsql/client'
import { initSchema } from '../kernel/db'
import { listAliveBranches } from '../kernel/branches'
import { dirRami } from '../kernel/semi/percorsi'
import { dirLavoro } from '../kernel/esperimento'
import { applicaProposta, type EsitoApplica } from './applica'
import { archivia, inattivi } from './archivia'
import { estraiFinestra, scriviEstratto, type Riepilogo } from './estrai'
import { chiudiFinestra, ultimaFinestra } from './finestra'
import { forka, type EsitoFork } from './fork'
import { scriviStorico } from './storico'
import { istantanea, verifica, type Istantanea } from './integrita'
import { riconcilia, type AzioneRiconcilia } from './riconcilia'

/**
 * Esecutore cloud: una notte del ciclo in un solo processo. Chiama direttamente le funzioni
 * deterministiche del nucleo e usa un agente solo per il passo creativo (digest e proposte,
 * `engine/prompt/digest.md`). Stesso contratto dell'esecutore locale (skill `simula-giorni`):
 *
 *   riconcilia → archivia i rami fermi da 7 giorni (mai l'ultimo vivo) → estrai la finestra
 *   (ultimaFinestra, ora] in `.ciclo/notte-<ora>/` → se nessun ramo è sopra soglia chiudi la
 *   finestra ed esci → altrimenti un'unica chiamata all'agente (tra istantanea e verifica
 *   d'integrità) → per ramo: applicaProposta, poi l'eventuale forka → chiudi la finestra, solo se
 *   l'agente ha consegnato una risposta valida.
 */

/** Esegue l'agente del digest in `cwd` e restituisce il suo JSON finale (schema `engine/digest-schema.json`). */
export type EseguiAgente = (prompt: string, opz: { cwd: string; modello: string }) => Promise<unknown>

export type OpzioniNotte = {
  /** Radice della repo dell'engine (cwd dell'agente, `PROGETTO` del prompt). */
  progetto: string
  /** URL dell'app per l'health check. */
  base: string
  modello: string
  /** Fine della finestra (ms). */
  ora: number
  agente: EseguiAgente
  /** Codice d'invito e PIN della sonda dell'health check. */
  invito: string
  pin: string
  /** Giorno dell'esperimento; di default i giorni dalla nascita del primo ramo (il primo è 1). */
  giorno?: number
  /** Giorni senza sessioni dopo cui un ramo si archivia. */
  giorniInattivita?: number
  applica?: typeof applicaProposta
  fork?: typeof forka
  /** Rigenera lo storico dei rami a notte chiusa (default `scriviStorico`). */
  storico?: (db: Client) => Promise<{ rami: string[] }>
  /** Ambiente da cui prendere i segreti da cercare nei file dell'agente (default `process.env`). */
  env?: Record<string, string | undefined>
}

export type EsitoNotte = {
  /** Un esito per ramo (più uno per l'eventuale fork), con le stesse parole dell'esecutore locale. */
  esiti: { ramo: string; esito: string }[]
  finestra: { da: number; a: number } | null
  chiusa: boolean
  giorno: number | null
  riconciliazione: AzioneRiconcilia[]
  /** File cambiati dall'agente fuori da `.ciclo/` e rimessi a posto; null se la verifica non è girata. */
  integrita: string[] | null
  /** Riepilogo dell'agente, o il motivo per cui il digest è fallito. */
  digest: { riepilogo: string } | { errore: string } | null
  /** Rami di cui lo storico è stato rigenerato a notte chiusa; null se non è stato aggiornato. */
  storico: string[] | null
  note: string[]
}

type VoceDigest = {
  id: string
  sopraSoglia: boolean
  proposta: boolean
  forkRichiesto: boolean
  motivazioneFork: string | null
  segmento: string | null
}

/**
 * Nomi di variabili d'ambiente che contengono segreti: non arrivano all'agente (salvo la chiave
 * dell'API, vedi agente-sdk.ts) e il loro valore non deve mai finire in un file pubblicato.
 */
// Non `GITHUB`: GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_WORKFLOW... non sono segreti (e
// `https://github.com` in una proposta è legittimo); GITHUB_TOKEN resta preso da TOKEN.
export const NOME_SEGRETO = /TOKEN|SECRET|KEY|PASSWORD|PIN|TURSO/i
const LUNGHEZZA_MINIMA_SEGRETO = 8

/** I valori (almeno 8 caratteri) delle variabili con un nome da segreto. */
export function valoriSegreti(env: Record<string, string | undefined>): string[] {
  const out = new Set<string>()
  for (const [k, v] of Object.entries(env)) {
    if (v !== undefined && NOME_SEGRETO.test(k) && v.length >= LUNGHEZZA_MINIMA_SEGRETO) out.add(v)
  }
  return [...out]
}

const GIORNO_MS = 86_400_000
export const GIORNI_INATTIVITA = 7
const CAMPI_VOCE = ['id', 'sopraSoglia', 'proposta', 'forkRichiesto', 'motivazioneFork', 'segmento'] as const

function messaggio(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** Controllo minimo della risposta dell'agente: `rami` è un array di voci con i campi dello schema. */
export function leggiRisposta(x: unknown): { rami: VoceDigest[]; riepilogo: string } {
  const non = (motivo: string) => new Error(`risposta dell'agente non valida: ${motivo}`)
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw non('non è un oggetto')
  const r = x as Record<string, unknown>
  if (!Array.isArray(r.rami)) throw non('manca l\'array rami')
  for (const v of r.rami) {
    if (!v || typeof v !== 'object') throw non('una voce di rami non è un oggetto')
    const manca = CAMPI_VOCE.filter((c) => !(c in v))
    if (manca.length) throw non(`una voce di rami non ha ${manca.join(', ')}`)
    const voce = v as Record<string, unknown>
    if (typeof voce.id !== 'string' || typeof voce.proposta !== 'boolean' || typeof voce.forkRichiesto !== 'boolean') {
      throw non('id, proposta o forkRichiesto di tipo sbagliato')
    }
  }
  return { rami: r.rami as VoceDigest[], riepilogo: typeof r.riepilogo === 'string' ? r.riepilogo : '' }
}

export function promptDigest(progetto: string, lavoro: string, giorno: number): string {
  return 'Variabili:\n\n' +
    `- PROGETTO: ${progetto}\n` +
    `- ESTRATTO_DIR: ${lavoro}\n` +
    `- LAVORO_DIR: ${lavoro}\n` +
    `- GIORNO: ${giorno}\n\n` +
    `Leggi ed esegui ${path.join(progetto, 'engine', 'prompt', 'digest.md')} con queste variabili ` +
    '(i percorsi relativi partono da PROGETTO). Consegna la risposta finale secondo lo schema.\n\n' +
    'Nota: in questo ambiente usa lo strumento valida_seme al posto del comando npm ' +
    '(`npm run valida-seme`): gli passi il percorso del file, risponde con errori e avvisi. ' +
    'Allo stesso modo usa lo strumento guarda al posto di `npm run ciclo:guarda` (ramo, cartella, file, come): ' +
    'ti restituisce direttamente le immagini dello schermo. ' +
    'Non hai una shell: per copiare un file leggilo e riscrivilo con lo strumento di scrittura, ' +
    'che può scrivere solo dentro .ciclo/. Con Grep non usare il parametro glob; restringi con path.'
}

/**
 * Riga di avviso per GitHub Actions (`::warning::`) quando il digest della notte è fallito, o null.
 * Il runner esce comunque con 0 (la finestra resta aperta e la notte dopo la rilegge): l'avviso
 * rende visibile il fallimento nel riepilogo del run. Il messaggio è codificato come vuole il
 * comando (`%`, CR e LF), così non può chiudere la riga né iniettare altri comandi.
 */
export function avvisoDigest(esito: Pick<EsitoNotte, 'digest'>): string | null {
  if (!esito.digest || !('errore' in esito.digest)) return null
  const testo = `Digest della notte fallito, finestra lasciata aperta: ${esito.digest.errore}`
  const codificato = testo.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
  return `::warning title=Ciclo notturno::${codificato}`
}

function esitoApplica(e: EsitoApplica): string {
  if (e.applicata) return `gen ${e.generazione}`
  return e.causa === 'infrastruttura' ? `infrastruttura: ${e.motivo}` : `scartata: ${e.motivo}`
}

function esitoFork(e: EsitoFork): string {
  return e.nato ? `fork in ${e.figlio}` : `fork annullato: ${e.motivo}`
}

/** Il file vivo sotto applicazione e la sua copia: lo rimette a posto `ripristinaInCorso`. */
let inCorso: { file: string; backup: Buffer } | null = null

/**
 * Per i gestori di segnale del processo (SIGINT/SIGTERM): rimette, in modo sincrono, il file vivo
 * che `applicaProposta` stava provando. Restituisce il file ripristinato, o null.
 */
export function ripristinaInCorso(): string | null {
  const c = inCorso
  if (!c) return null
  try { fs.writeFileSync(c.file, c.backup) } catch { return null }
  return c.file
}

async function giornoDa(db: Client, ora: number): Promise<number> {
  const r = await db.execute('SELECT MIN(created_at) AS m FROM branches')
  const nascita = Number(r.rows[0]?.m ?? ora)
  return Math.max(1, Math.floor((ora - nascita) / GIORNO_MS) + 1)
}

export async function eseguiNotte(db: Client, opz: OpzioniNotte): Promise<EsitoNotte> {
  const applica = opz.applica ?? applicaProposta
  const fork = opz.fork ?? forka
  const esito: EsitoNotte = {
    esiti: [], finestra: null, chiusa: false, giorno: null, riconciliazione: [], integrita: null, digest: null,
    storico: null, note: [],
  }
  const segna = (ramo: string, testo: string) => esito.esiti.push({ ramo, esito: testo })
  // L'agente legge testi degli utenti: un'iniezione potrebbe fargli copiare un segreto in una
  // proposta, che poi verrebbe pubblicata. Ogni suo file passa da qui prima di applica e forka.
  const segreti = valoriSegreti(opz.env ?? process.env)
  const conSegreto = (...testi: (string | null | undefined)[]) =>
    testi.some((t) => typeof t === 'string' && segreti.some((v) => t.includes(v)))
  const senzaSegreti = (t: string) => segreti.reduce((acc, v) => acc.split(v).join('[segreto rimosso]'), t)

  await initSchema(db)
  esito.riconciliazione = await riconcilia(db)
  if ((await listAliveBranches(db)).length === 0) return esito

  // Archiviazione su giorni reali, prima dell'estrazione: i rami archiviati non contano più.
  for (const id of await inattivi(db, { giorni: opz.giorniInattivita ?? GIORNI_INATTIVITA, ora: opz.ora })) {
    try {
      await archivia(db, id, `${opz.giorniInattivita ?? GIORNI_INATTIVITA} giorni senza sessioni.`)
      segna(id, 'archiviato')
    } catch (e) {
      segna(id, `archiviazione fallita: ${messaggio(e)}`)
    }
  }

  const da = await ultimaFinestra(db)
  const a = opz.ora
  if (!Number.isFinite(a) || a < da) throw new Error(`Finestra non valida: da=${da}, a=${a}.`)
  esito.finestra = { da, a }
  const giorno = opz.giorno ?? await giornoDa(db, a)
  esito.giorno = giorno

  const lavoro = path.posix.join(dirLavoro(), `notte-${a}`)
  const dir = path.join(opz.progetto, lavoro)
  const riep: Riepilogo = scriviEstratto(dir, await estraiFinestra(db, { da, a }))

  const chiudi = async () => {
    await chiudiFinestra(db, { da, a, esecutore: 'cloud' })
    esito.chiusa = true
    // Lo storico si ricostruisce da capo: un errore qui non tocca la notte, la prossima lo rifà.
    try {
      esito.storico = (await (opz.storico ?? scriviStorico)(db)).rami
    } catch (e) {
      esito.note.push(`storico non aggiornato: ${messaggio(e)}`)
    }
  }

  if (!riep.rami.some((r) => r.sopraSoglia)) {
    for (const r of riep.rami) segna(r.id, 'salta')
    await chiudi()
    return esito
  }

  // Digest e proposte: l'agente scrive solo in .ciclo/; ogni altro file torna com'era (anche nella
  // repo degli esperimenti, se l'esperimento attivo sta fuori dall'engine).
  let albero: Istantanea | null = null
  try {
    albero = istantanea(opz.progetto)
  } catch (e) {
    esito.note.push(`integrità non verificata (istantanea fallita): ${messaggio(e)}`)
  }
  let voci: Map<string, VoceDigest> | null = null
  try {
    const risposta = leggiRisposta(await opz.agente(promptDigest(opz.progetto, lavoro, giorno), {
      cwd: opz.progetto, modello: opz.modello,
    }))
    voci = new Map(risposta.rami.map((v) => [v.id, v]))
    esito.digest = { riepilogo: senzaSegreti(risposta.riepilogo) }
  } catch (e) {
    esito.digest = { errore: senzaSegreti(messaggio(e)) }
  } finally {
    if (albero) {
      try {
        esito.integrita = verifica(opz.progetto, albero).integrita
      } catch (e) {
        esito.note.push(`integrità non verificata (verifica fallita): ${messaggio(e)}`)
      }
    }
  }

  if (voci === null) {
    // Agente fallito: niente applicazioni, finestra aperta (la notte dopo la rilegge).
    const errore = (esito.digest as { errore: string }).errore
    for (const r of riep.rami) segna(r.id, r.sopraSoglia ? `salta: digest fallito: ${errore}` : 'salta')
    return esito
  }

  for (const r of riep.rami) {
    if (!r.sopraSoglia) { segna(r.id, 'salta'); continue }
    const v = voci.get(r.id)
    if (!v || v.proposta !== true) { segna(r.id, 'salta: sopra soglia ma nessuna proposta valida'); continue }
    const cartella = path.join(dir, r.id)
    const leggi = (nome: string) => {
      const file = path.join(cartella, nome)
      return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
    }
    const propostaHtml = leggi('proposta.html')
    const changelog = leggi('changelog.md')
    const digest = leggi('digest.md')
    if (propostaHtml === null) { segna(r.id, 'salta: proposta mancante'); continue }
    if (changelog === null || digest === null) {
      const mancano = [changelog === null && 'changelog.md', digest === null && 'digest.md'].filter(Boolean)
      segna(r.id, `salta: proposta incompleta (manca ${mancano.join(', ')})`)
      continue
    }
    const figlioHtml = v.forkRichiesto ? leggi('figlio.html') : null
    const figlioChangelog = v.forkRichiesto ? leggi('figlio-changelog.md') : null
    const motivazione = v.forkRichiesto ? leggi('motivazione.txt') : null
    const segmento = typeof v.segmento === 'string' ? v.segmento : undefined
    if (conSegreto(propostaHtml, changelog, digest, figlioHtml, figlioChangelog, motivazione, v.forkRichiesto ? segmento : null)) {
      // Né applica né forka: scriverebbero proposta, changelog o digest nella lineage pubblicata.
      segna(r.id, 'scartata: contiene un segreto')
      continue
    }

    const viva = path.join(dirRami(), r.id, 'index.html')
    try {
      inCorso = fs.existsSync(viva) ? { file: viva, backup: fs.readFileSync(viva) } : null
      segna(r.id, esitoApplica(await applica(db, {
        id: r.id, propostaHtml, changelog, digest, modello: opz.modello, base: opz.base,
        invito: opz.invito, pin: opz.pin, giorno, gestisciSegnali: false,
      })))
    } catch (e) {
      segna(r.id, `infrastruttura: ${messaggio(e)}`)
    } finally {
      inCorso = null
    }

    if (!v.forkRichiesto) continue
    if (figlioHtml === null || figlioChangelog === null || motivazione === null) {
      const mancano = [
        figlioHtml === null && 'figlio.html', figlioChangelog === null && 'figlio-changelog.md',
        motivazione === null && 'motivazione.txt',
      ].filter(Boolean)
      segna(r.id, `fork annullato: mancano ${mancano.join(', ')}`)
      continue
    }
    try {
      segna(r.id, esitoFork(await fork(db, {
        padre: r.id, figlioHtml, changelog: figlioChangelog, digest, motivazione,
        segmento, giorno,
        modello: opz.modello, base: opz.base, invito: opz.invito, pin: opz.pin, gestisciSegnali: false,
      })))
    } catch (e) {
      segna(r.id, `fork annullato: ${messaggio(e)}`)
    }
  }

  await chiudi()
  return esito
}
