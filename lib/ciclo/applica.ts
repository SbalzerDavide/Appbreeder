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

export type EsitoApplica = { applicata: true; generazione: number } | { applicata: false; motivo: string }

export type OpzioniApplica = {
  id: string
  propostaHtml: string
  changelog: string
  digest: string
  modello: string
  base: string
  invito: string
  pin: string
  eseguiTest?: () => Promise<boolean>
  salute?: typeof controllaSalute
}

/**
 * `npm test` nella cartella del progetto: true se esce con 0. L'output va su stderr, perché lo
 * stdout dei comandi del ciclo è riservato al JSON dell'esito.
 */
export function eseguiNpmTest(cwd: string = process.cwd()): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const figlio = spawn('npm', ['test'], { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: process.env })
    figlio.stdout.pipe(process.stderr, { end: false })
    figlio.stderr.pipe(process.stderr, { end: false })
    figlio.on('error', reject)
    figlio.on('close', (codice) => resolve(codice === 0))
  })
}

function messaggio(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/**
 * Gate deterministico di una proposta: ramo vivo → validatore → backup di `rami/<id>/index.html`
 * → installazione → `npm test` → health check nel browser → registro della generazione N+1.
 * Qualunque fallimento dopo il ramo vivo lascia `lineage/<id>/gen-<N+1>-scartata.md` col motivo;
 * dopo l'installazione ripristina anche il file originale, byte per byte.
 */
export async function applicaProposta(db: Client, opz: OpzioniApplica): Promise<EsitoApplica> {
  const { id } = opz
  if (!idValido(id)) return { applicata: false, motivo: `id di ramo non valido: «${id}».` }
  const ramo = await getBranch(db, id)
  if (!ramo) return { applicata: false, motivo: `Il ramo «${id}» non esiste.` }
  if (ramo.status !== 'alive') return { applicata: false, motivo: `Il ramo «${id}» non è vivo (stato: ${ramo.status}).` }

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
    return { applicata: false, motivo }
  }

  const { errori, dichiarazione } = validaSeme(opz.propostaHtml, caricaLibrerie())
  if (errori.length) return scarta(`La proposta non supera il validatore:\n- ${errori.join('\n- ')}`)
  if (!dichiarazione) return scarta('La proposta non supera il validatore: manca la dichiarazione del seme.')

  const viva = path.join(dirRami(), id, 'index.html')
  let backup: Buffer
  try {
    backup = fs.readFileSync(viva)
  } catch (e) {
    return scarta(`Impossibile leggere il seme attuale ${viva}: ${messaggio(e)}`)
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `applica-${id}-`))
  const screenshot = path.join(tmp, 'screenshot.png')
  try {
    fs.writeFileSync(viva, opz.propostaHtml)

    let motivo: string | null = null
    try {
      if (!(await (opz.eseguiTest ?? eseguiNpmTest)())) motivo = 'npm test fallito con la proposta installata.'
    } catch (e) {
      motivo = `npm test non eseguibile: ${messaggio(e)}`
    }
    if (motivo === null) {
      try {
        await assicuraSonda(db, opz.pin)
        const esito = await (opz.salute ?? controllaSalute)({
          base: opz.base, id, screenshot, invito: opz.invito, pin: opz.pin,
        })
        if (!esito.ok) motivo = `Health check fallito: ${esito.motivo}`
      } catch (e) {
        motivo = `Health check non eseguibile: ${messaggio(e)}`
      }
    }
    if (motivo === null) {
      try {
        const generazione = await registraGenerazione(db, {
          id, html: opz.propostaHtml, changelog: opz.changelog, digest: opz.digest,
          modello: opz.modello, screenshot,
        })
        return { applicata: true, generazione }
      } catch (e) {
        motivo = `Registrazione della generazione fallita: ${messaggio(e)}`
      }
    }

    fs.writeFileSync(viva, backup)
    return scarta(motivo)
  } catch (e) {
    // Errore inatteso (per esempio in scrittura): il seme originale torna comunque al suo posto.
    fs.writeFileSync(viva, backup)
    return scarta(`Errore durante l'applicazione: ${messaggio(e)}`)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
