import fs from 'node:fs'
import path from 'node:path'
import type { Client } from '@libsql/client'
import { creaRamo, getBranch, listAliveBranches } from '../kernel/branches'
import { copiaDocumenti } from '../kernel/documenti'
import { prossimoId } from '../kernel/semi/id-ramo'
import { dirLineage, dirRami, idValido } from '../kernel/semi/percorsi'
import { applicaProposta, type CausaRifiuto } from './applica'

export const MAX_RAMI_VIVI = 4

export type EsitoFork =
  | { nato: true; figlio: string; generazione: number }
  | { nato: false; motivo: string; causa?: CausaRifiuto }

export type OpzioniFork = {
  padre: string
  figlioHtml: string
  changelog: string
  digest: string
  motivazione: string
  modello: string
  base: string
  invito: string
  pin: string
  applica?: typeof applicaProposta
}

/** Rimuove ogni traccia del figlio (rami, documenti, branches, generations, lineage); gli eventi restano. */
export async function annullaFork(db: Client, figlio: string): Promise<void> {
  if (!idValido(figlio)) return
  fs.rmSync(path.join(dirRami(), figlio), { recursive: true, force: true })
  fs.rmSync(path.join(dirLineage(), figlio), { recursive: true, force: true })
  await db.execute({ sql: 'DELETE FROM documenti WHERE ramo = ?', args: [figlio] })
  await db.execute({ sql: 'DELETE FROM generations WHERE branch_id = ?', args: [figlio] })
  await db.execute({ sql: 'DELETE FROM branches WHERE id = ?', args: [figlio] })
}

/**
 * Fork indipendente dal seme: copia pagina e documenti del padre in un nuovo ramo, poi il figlio
 * riceve la sua prima mutazione (`figlioHtml`) attraverso lo stesso gate di `applicaProposta`.
 * Se la mutazione fallisce il fork è annullato e l'id resta libero.
 */
export async function forka(db: Client, opz: OpzioniFork): Promise<EsitoFork> {
  const padre = idValido(opz.padre) ? await getBranch(db, opz.padre) : null
  if (!padre) return { nato: false, motivo: `Il ramo padre «${opz.padre}» non esiste.` }
  if (padre.status !== 'alive') {
    return { nato: false, motivo: `Il ramo padre «${opz.padre}» non è vivo (stato: ${padre.status}).` }
  }
  const vivi = await listAliveBranches(db)
  if (vivi.length >= MAX_RAMI_VIVI) {
    return { nato: false, motivo: `Ci sono già ${vivi.length} rami vivi (massimo ${MAX_RAMI_VIVI}).` }
  }
  const sorgente = path.join(dirRami(), padre.id)
  if (!fs.existsSync(path.join(sorgente, 'index.html'))) {
    return { nato: false, motivo: `Manca il seme del padre: ${path.join(sorgente, 'index.html')}.` }
  }

  const figlio = await prossimoId(db)
  try {
    fs.cpSync(sorgente, path.join(dirRami(), figlio), { recursive: true })
    await copiaDocumenti(db, padre.id, figlio)
    await creaRamo(db, { id: figlio, parentId: padre.id, generazione: padre.current_generation })
    const dir = path.join(dirLineage(), figlio)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'ORIGINE.md'), [
      `# Origine di ${figlio}`,
      '',
      `- padre: ${padre.id}`,
      `- generazione del padre: ${padre.current_generation}`,
      `- quando: ${new Date().toISOString()}`,
      '',
      '## Motivazione',
      '',
      opz.motivazione.trim(),
      '',
    ].join('\n'))
  } catch (e) {
    await annullaFork(db, figlio)
    return { nato: false, motivo: `Creazione del figlio fallita: ${e instanceof Error ? e.message : String(e)}` }
  }

  const applica = opz.applica ?? applicaProposta
  let esito
  try {
    esito = await applica(db, {
      id: figlio, propostaHtml: opz.figlioHtml, changelog: opz.changelog, digest: opz.digest,
      modello: opz.modello, base: opz.base, invito: opz.invito, pin: opz.pin,
    })
  } catch (e) {
    await annullaFork(db, figlio)
    return { nato: false, motivo: `Mutazione del figlio non eseguibile: ${e instanceof Error ? e.message : String(e)}`, causa: 'infrastruttura' }
  }
  if (!esito.applicata) {
    await annullaFork(db, figlio)
    return { nato: false, motivo: `Mutazione del figlio rifiutata: ${esito.motivo}`, causa: esito.causa }
  }
  return { nato: true, figlio, generazione: esito.generazione }
}
