import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import type { Client } from '@libsql/client'
import { getBranch } from '../kernel/branches'
import { caricaLibrerie } from '../kernel/semi/librerie'
import { validaSeme } from '../kernel/semi/validatore'
import { dirLineage, dirRami, idValido } from '../kernel/semi/percorsi'
import { controllaSalute } from './salute'
import { ambienteTest } from './ambiente'
import { registraGenerazione } from './registra'
import { assicuraSonda } from './sonda'
import { intestazione, marcaTempo, scriviNota } from './memoria'

/**
 * `causa` separa le proposte rifiutate dai controlli (`proposta`: validatore, test falliti,
 * pageerror, stato HTTP, telemetria) dai controlli che non sono riusciti a girare
 * (`infrastruttura`: server giù, browser assente, test oltre il tempo, login della sonda...).
 * Le prime lasciano `lineage/<id>/scartate/<quando>-gen-<N+1>.md` (motivo, changelog, digest);
 * le seconde `lineage/<id>/notti/<quando>.md` («non valutata»): l'AI non deve imparare che una
 * buona mutazione è stata «rifiutata» perché quella notte mancava il server, ma non deve nemmeno
 * perdere il digest di quella notte.
 *
 * `ripristinatoDaLineage: true` segnala che il file vivo `rami/<id>/index.html` non coincideva
 * con la generazione registrata ed è stato riportato a `lineage/<id>/gen-<N>/index.html` prima
 * di provare la proposta.
 */
export type CausaRifiuto = 'proposta' | 'infrastruttura'
export type EsitoApplica =
  | { applicata: true; generazione: number; ripristinatoDaLineage?: true }
  | { applicata: false; motivo: string; causa: CausaRifiuto; ripristinatoDaLineage?: true }

export type OpzioniApplica = {
  id: string
  propostaHtml: string
  changelog: string
  digest: string
  modello: string
  base: string
  invito: string
  pin: string
  /** Giorno dell'esperimento (se l'esecutore lo conosce): finisce nelle intestazioni della lineage. */
  giorno?: number
  /** true se i test passano, false se falliscono; un'eccezione vuol dire «non eseguibili». */
  eseguiTest?: () => Promise<boolean>
  salute?: typeof controllaSalute
  /** Tempo massimo di `npm test` (solo per l'esecuzione predefinita). */
  timeoutTestMs?: number
  /**
   * Solo per i processi CLI: su SIGINT/SIGTERM/SIGHUP ripristina il file e chiama `process.exit`.
   * Un chiamante in-process (l'esecutore cloud) lo lascia a false e gestisce i segnali da sé.
   */
  gestisciSegnali?: boolean
}

export const TIMEOUT_TEST_MS = 5 * 60_000
const SEGNALI = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 } as const

/**
 * `npm test` nella cartella del progetto: true se esce con 0, false se fallisce. Rifiuta (test
 * non eseguibili) se non parte o se supera `timeoutMs`: in quel caso l'intero gruppo di processi
 * (npm e vitest) viene ucciso con SIGKILL, come all'uscita del processo padre. L'output va su
 * stderr, perché lo stdout dei comandi del ciclo è riservato al JSON dell'esito. L'ambiente è
 * quello del processo senza i segreti dell'esecutore (`ambienteTest`): la proposta è installata.
 */
export function eseguiNpmTest(
  {
    cwd = process.cwd(),
    timeoutMs = TIMEOUT_TEST_MS,
    comando = ['npm', ['test']],
    // Il cast solo per i tipi di Next, che rendono obbligatorio NODE_ENV in ProcessEnv.
    env = ambienteTest(process.env) as NodeJS.ProcessEnv,
  }: { cwd?: string; timeoutMs?: number; comando?: [string, string[]]; env?: NodeJS.ProcessEnv } = {}
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    // Gruppo di processi proprio: un solo kill raggiunge anche i figli di npm.
    const figlio = spawn(comando[0], comando[1], {
      cwd, stdio: ['ignore', 'pipe', 'pipe'], env, detached: true,
    })
    const uccidi = () => {
      if (figlio.pid === undefined || figlio.exitCode !== null || figlio.signalCode !== null) return
      try { process.kill(-figlio.pid, 'SIGKILL') } catch { try { figlio.kill('SIGKILL') } catch {} }
    }
    let scaduto = false
    const timer = setTimeout(() => { scaduto = true; uccidi() }, timeoutMs)
    process.once('exit', uccidi)
    const chiudi = () => { clearTimeout(timer); process.off('exit', uccidi) }
    figlio.stdout.pipe(process.stderr, { end: false })
    figlio.stderr.pipe(process.stderr, { end: false })
    figlio.on('error', (e) => { chiudi(); reject(e) })
    figlio.on('close', (codice) => {
      chiudi()
      if (scaduto) reject(new Error(`npm test oltre ${Math.round(timeoutMs / 1000)} s: interrotto.`))
      else resolve(codice === 0)
    })
  })
}

function messaggio(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/**
 * Gate deterministico di una proposta: ramo vivo → integrità del file vivo → validatore → backup
 * di `rami/<id>/index.html` → installazione → `npm test` → health check nel browser → registro
 * della generazione N+1. Dopo l'installazione ogni fallimento ripristina il file originale, byte
 * per byte (anche su SIGINT/SIGTERM/SIGHUP se `gestisciSegnali`). Una proposta identica al file
 * attuale («nessuna modifica») che non passa test o health check è un guasto d'infrastruttura:
 * il file è quello che gira già.
 */
export async function applicaProposta(db: Client, opz: OpzioniApplica): Promise<EsitoApplica> {
  const { id } = opz
  if (!idValido(id)) return { applicata: false, motivo: `id di ramo non valido: «${id}».`, causa: 'infrastruttura' }
  const ramo = await getBranch(db, id)
  if (!ramo) return { applicata: false, motivo: `Il ramo «${id}» non esiste.`, causa: 'infrastruttura' }
  if (ramo.status !== 'alive') {
    return { applicata: false, motivo: `Il ramo «${id}» non è vivo (stato: ${ramo.status}).`, causa: 'infrastruttura' }
  }

  const prossima = ramo.current_generation + 1
  const quando = new Date()
  const dirRamo = path.join(dirLineage(), id)
  let ripristinato = false
  const segna = <T extends EsitoApplica>(e: T): T => (ripristinato ? { ...e, ripristinatoDaLineage: true } : e)
  const testa = (titolo: string) => [titolo, '', ...intestazione(quando, opz.giorno), `- modello: ${opz.modello}`, '']
  const digest = opz.digest.trim()

  const infrastruttura = (motivo: string): EsitoApplica => {
    try {
      scriviNota(path.join(dirRamo, 'notti'), marcaTempo(quando), [
        ...testa('# Notte non valutata'),
        `non valutata: ${motivo}`,
        '',
        '## Digest',
        '',
        digest,
        '',
      ].join('\n'))
    } catch (e) {
      motivo += ` (e non è stato possibile scrivere la nota della notte: ${messaggio(e)})`
    }
    return segna({ applicata: false, motivo, causa: 'infrastruttura' })
  }
  const scarta = (motivo: string): EsitoApplica => {
    try {
      scriviNota(path.join(dirRamo, 'scartate'), `${marcaTempo(quando)}-gen-${prossima}`, [
        ...testa(`# Generazione ${prossima} scartata`),
        '## Motivo',
        '',
        motivo,
        '',
        '## Changelog proposto',
        '',
        opz.changelog.trim(),
        '',
        '## Digest',
        '',
        digest,
        '',
      ].join('\n'))
    } catch (e) {
      motivo += ` (e non è stato possibile scrivere il file della proposta scartata: ${messaggio(e)})`
    }
    return segna({ applicata: false, motivo, causa: 'proposta' })
  }

  // Integrità: il file vivo deve essere la generazione registrata. Se non lo è (installazione
  // interrotta da SIGKILL/OOM, scrittura diretta di un agente) torna quella registrata. Un figlio
  // appena nato da un fork non ha ancora la sua cartella: niente da confrontare.
  const viva = path.join(dirRami(), id, 'index.html')
  const registrata = path.join(dirRamo, `gen-${ramo.current_generation}`, 'index.html')
  try {
    if (fs.existsSync(registrata)) {
      const atteso = fs.readFileSync(registrata)
      const attuale = fs.existsSync(viva) ? fs.readFileSync(viva) : null
      if (!attuale || !attuale.equals(atteso)) {
        fs.mkdirSync(path.dirname(viva), { recursive: true })
        fs.writeFileSync(viva, atteso)
        ripristinato = true
        console.error(`Il file vivo ${viva} non coincideva con ${registrata}: ripristinato dalla lineage.`)
      }
    }
  } catch (e) {
    return infrastruttura(`Controllo d'integrità del file vivo fallito: ${messaggio(e)}`)
  }

  const { errori, dichiarazione } = validaSeme(opz.propostaHtml, caricaLibrerie())
  if (errori.length) return scarta(`La proposta non supera il validatore:\n- ${errori.join('\n- ')}`)
  if (!dichiarazione) return scarta('La proposta non supera il validatore: manca la dichiarazione del seme.')

  let backup: Buffer
  try {
    backup = fs.readFileSync(viva)
  } catch (e) {
    return infrastruttura(`Impossibile leggere il seme attuale ${viva}: ${messaggio(e)}`)
  }
  const identica = Buffer.from(opz.propostaHtml).equals(backup)

  // Interrotto mentre la proposta è installata (per esempio dal timeout dell'esecutore): il
  // `finally` non girerebbe, quindi il ripristino avviene qui, in modo sincrono, prima di uscire.
  const gestori = !opz.gestisciSegnali ? [] : Object.entries(SEGNALI).map(([segnale, codice]) => {
    const gestore = () => {
      try { fs.writeFileSync(viva, backup) } catch {}
      process.exit(codice)
    }
    process.once(segnale, gestore)
    return [segnale, gestore] as const
  })

  let tmp: string | null = null
  try {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), `applica-${id}-`))
    const screenshot = path.join(tmp, 'screenshot.png')
    fs.writeFileSync(viva, opz.propostaHtml)

    let rifiuto: { motivo: string; causa: CausaRifiuto } | null = null
    try {
      const eseguiTest = opz.eseguiTest ?? (() => eseguiNpmTest({ timeoutMs: opz.timeoutTestMs }))
      // Un secondo tentativo prima di scartare: un test instabile dell'engine (che non legge il seme)
      // non deve costare una proposta buona.
      if (!(await eseguiTest()) && !(await eseguiTest())) {
        rifiuto = { motivo: 'npm test fallito con la proposta installata (due tentativi).', causa: 'proposta' }
      }
    } catch (e) {
      rifiuto = { motivo: `npm test non eseguibile: ${messaggio(e)}`, causa: 'infrastruttura' }
    }
    if (rifiuto === null) {
      try {
        await assicuraSonda(db, opz.pin)
        const esito = await (opz.salute ?? controllaSalute)({
          base: opz.base, id, screenshot, invito: opz.invito, pin: opz.pin,
        })
        if (!esito.ok) {
          rifiuto = esito.infrastruttura
            ? { motivo: `Health check non eseguibile: ${esito.motivo}`, causa: 'infrastruttura' }
            : { motivo: `Health check fallito: ${esito.motivo}`, causa: 'proposta' }
        }
      } catch (e) {
        rifiuto = { motivo: `Health check non eseguibile: ${messaggio(e)}`, causa: 'infrastruttura' }
      }
    }
    if (rifiuto === null) {
      try {
        const generazione = await registraGenerazione(db, {
          id, html: opz.propostaHtml, changelog: opz.changelog, digest: opz.digest,
          modello: opz.modello, screenshot, quando, giorno: opz.giorno,
        })
        return segna({ applicata: true, generazione })
      } catch (e) {
        rifiuto = { motivo: `Registrazione della generazione fallita: ${messaggio(e)}`, causa: 'infrastruttura' }
      }
    }
    // «Nessuna modifica» che fallisce: il file è quello che gira già, la colpa non è sua.
    if (identica && rifiuto.causa === 'proposta') {
      rifiuto = {
        motivo: `${rifiuto.motivo} La proposta è identica al file attuale: il guasto non dipende da lei.`,
        causa: 'infrastruttura',
      }
    }

    fs.writeFileSync(viva, backup)
    return rifiuto.causa === 'proposta' ? scarta(rifiuto.motivo) : infrastruttura(rifiuto.motivo)
  } catch (e) {
    // Errore inatteso (per esempio in scrittura): il seme originale torna comunque al suo posto.
    try { fs.writeFileSync(viva, backup) } catch {}
    return infrastruttura(`Errore durante l'applicazione: ${messaggio(e)}`)
  } finally {
    for (const [segnale, gestore] of gestori) process.off(segnale, gestore)
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true })
  }
}
