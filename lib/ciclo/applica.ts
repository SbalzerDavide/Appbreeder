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
import { registraGenerazione } from './registra'
import { assicuraSonda } from './sonda'

/**
 * `causa` separa le proposte rifiutate dai controlli (`proposta`: validatore, test falliti,
 * pageerror, stato HTTP, telemetria) dai controlli che non sono riusciti a girare
 * (`infrastruttura`: server giù, browser assente, test oltre il tempo, login della sonda...).
 * Solo le prime lasciano `gen-<N+1>-scartata.md`: l'AI non deve imparare che una buona mutazione
 * è stata «rifiutata» perché quella notte mancava il server.
 */
export type CausaRifiuto = 'proposta' | 'infrastruttura'
export type EsitoApplica =
  | { applicata: true; generazione: number }
  | { applicata: false; motivo: string; causa: CausaRifiuto }

export type OpzioniApplica = {
  id: string
  propostaHtml: string
  changelog: string
  digest: string
  modello: string
  base: string
  invito: string
  pin: string
  /** true se i test passano, false se falliscono; un'eccezione vuol dire «non eseguibili». */
  eseguiTest?: () => Promise<boolean>
  salute?: typeof controllaSalute
  /** Tempo massimo di `npm test` (solo per l'esecuzione predefinita). */
  timeoutTestMs?: number
}

export const TIMEOUT_TEST_MS = 5 * 60_000
const SEGNALI = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 } as const

/**
 * `npm test` nella cartella del progetto: true se esce con 0, false se fallisce. Rifiuta (test
 * non eseguibili) se non parte o se supera `timeoutMs`: in quel caso l'intero gruppo di processi
 * (npm e vitest) viene ucciso con SIGKILL, come all'uscita del processo padre. L'output va su
 * stderr, perché lo stdout dei comandi del ciclo è riservato al JSON dell'esito.
 */
export function eseguiNpmTest(
  {
    cwd = process.cwd(),
    timeoutMs = TIMEOUT_TEST_MS,
    comando = ['npm', ['test']],
  }: { cwd?: string; timeoutMs?: number; comando?: [string, string[]] } = {}
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    // Gruppo di processi proprio: un solo kill raggiunge anche i figli di npm.
    const figlio = spawn(comando[0], comando[1], {
      cwd, stdio: ['ignore', 'pipe', 'pipe'], env: process.env, detached: true,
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
 * Gate deterministico di una proposta: ramo vivo → validatore → backup di `rami/<id>/index.html`
 * → installazione → `npm test` → health check nel browser → registro della generazione N+1.
 * Dopo l'installazione ogni fallimento ripristina il file originale, byte per byte, anche se il
 * processo riceve SIGINT/SIGTERM/SIGHUP mentre la proposta è installata. I rifiuti della
 * proposta lasciano `lineage/<id>/gen-<N+1>-scartata.md` col motivo; quelli d'infrastruttura no.
 */
export async function applicaProposta(db: Client, opz: OpzioniApplica): Promise<EsitoApplica> {
  const { id } = opz
  const infrastruttura = (motivo: string): EsitoApplica => ({ applicata: false, motivo, causa: 'infrastruttura' })
  if (!idValido(id)) return infrastruttura(`id di ramo non valido: «${id}».`)
  const ramo = await getBranch(db, id)
  if (!ramo) return infrastruttura(`Il ramo «${id}» non esiste.`)
  if (ramo.status !== 'alive') return infrastruttura(`Il ramo «${id}» non è vivo (stato: ${ramo.status}).`)

  const prossima = ramo.current_generation + 1
  const scarta = (motivo: string): EsitoApplica => {
    const testo = [
      `# Generazione ${prossima} scartata`,
      '',
      `- quando: ${new Date().toISOString()}`,
      `- modello: ${opz.modello}`,
      '',
      '## Motivo',
      '',
      motivo,
      '',
      '## Changelog proposto',
      '',
      opz.changelog.trim(),
      '',
    ].join('\n')
    try {
      const dir = path.join(dirLineage(), id)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, `gen-${prossima}-scartata.md`), testo)
    } catch (e) {
      motivo += ` (e non è stato possibile scrivere il file della proposta scartata: ${messaggio(e)})`
    }
    return { applicata: false, motivo, causa: 'proposta' }
  }

  const { errori, dichiarazione } = validaSeme(opz.propostaHtml, caricaLibrerie())
  if (errori.length) return scarta(`La proposta non supera il validatore:\n- ${errori.join('\n- ')}`)
  if (!dichiarazione) return scarta('La proposta non supera il validatore: manca la dichiarazione del seme.')

  const viva = path.join(dirRami(), id, 'index.html')
  let backup: Buffer
  try {
    backup = fs.readFileSync(viva)
  } catch (e) {
    return infrastruttura(`Impossibile leggere il seme attuale ${viva}: ${messaggio(e)}`)
  }

  // Interrotto mentre la proposta è installata (per esempio dal timeout dell'esecutore): il
  // `finally` non girerebbe, quindi il ripristino avviene qui, in modo sincrono, prima di uscire.
  const gestori = Object.entries(SEGNALI).map(([segnale, codice]) => {
    const gestore = () => {
      try { fs.writeFileSync(viva, backup) } catch {}
      process.exit(codice)
    }
    process.once(segnale, gestore)
    return [segnale, gestore] as const
  })

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `applica-${id}-`))
  const screenshot = path.join(tmp, 'screenshot.png')
  try {
    fs.writeFileSync(viva, opz.propostaHtml)

    let rifiuto: { motivo: string; causa: CausaRifiuto } | null = null
    try {
      const eseguiTest = opz.eseguiTest ?? (() => eseguiNpmTest({ timeoutMs: opz.timeoutTestMs }))
      if (!(await eseguiTest())) rifiuto = { motivo: 'npm test fallito con la proposta installata.', causa: 'proposta' }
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
          modello: opz.modello, screenshot,
        })
        return { applicata: true, generazione }
      } catch (e) {
        rifiuto = { motivo: `Registrazione della generazione fallita: ${messaggio(e)}`, causa: 'infrastruttura' }
      }
    }

    fs.writeFileSync(viva, backup)
    return rifiuto.causa === 'proposta' ? scarta(rifiuto.motivo) : infrastruttura(rifiuto.motivo)
  } catch (e) {
    // Errore inatteso (per esempio in scrittura): il seme originale torna comunque al suo posto.
    fs.writeFileSync(viva, backup)
    return infrastruttura(`Errore durante l'applicazione: ${messaggio(e)}`)
  } finally {
    for (const [segnale, gestore] of gestori) process.off(segnale, gestore)
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
