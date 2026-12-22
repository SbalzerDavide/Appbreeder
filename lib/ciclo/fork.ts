import fs from 'node:fs'
import path from 'node:path'
import type { Client } from '@libsql/client'
import { creaRamo, getBranch, listAliveBranches } from '../kernel/branches'
import { copiaDocumenti } from '../kernel/documenti'
import { prossimoId } from '../kernel/semi/id-ramo'
import { dirLineage, dirRami, idValido } from '../kernel/semi/percorsi'
import { applicaProposta, type CausaRifiuto } from './applica'
import { intestazione, marcaTempo, scriviNota } from './memoria'
import { segmentiFork, segmentoAmmesso, type Caratteristica } from './segmenti'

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
  /**
   * Segmento demografico che si stacca (dal digest), nella forma `<campo>: <valori>`: deve nominare
   * almeno una caratteristica attiva e nessuna spenta, altrimenti il fork è rifiutato.
   */
  segmento?: string
  /** Caratteristiche ammesse per il fork; di default quelle di `CICLO_SEGMENTI_FORK`. */
  segmenti?: Caratteristica[]
  /** Giorno dell'esperimento, se noto: finisce nelle intestazioni della lineage. */
  giorno?: number
  modello: string
  base: string
  invito: string
  pin: string
  applica?: typeof applicaProposta
  /** Passato ad `applicaProposta`: solo per i processi CLI. */
  gestisciSegnali?: boolean
}

/**
 * Rimuove ogni traccia del figlio; gli eventi restano. Prima la riga `branches` (il ramo smette
 * subito di esistere per lobby e routing), poi generazioni e documenti, infine i file: un
 * annullamento interrotto lascia al più file orfani, mai un ramo vivo senza pagina.
 */
export async function annullaFork(db: Client, figlio: string): Promise<void> {
  if (!idValido(figlio)) return
  await db.execute({ sql: 'DELETE FROM branches WHERE id = ?', args: [figlio] })
  await db.execute({ sql: 'DELETE FROM generations WHERE branch_id = ?', args: [figlio] })
  await db.execute({ sql: 'DELETE FROM documenti WHERE ramo = ?', args: [figlio] })
  fs.rmSync(path.join(dirRami(), figlio), { recursive: true, force: true })
  fs.rmSync(path.join(dirLineage(), figlio), { recursive: true, force: true })
}

/** Nota `lineage/<padre>/fork-annullati/<quando>.md`: le notti successive sanno cosa non ha funzionato. */
function notaForkAnnullato(opz: OpzioniFork, quando: Date, figlio: string, motivo: string): string {
  try {
    scriviNota(path.join(dirLineage(), opz.padre, 'fork-annullati'), marcaTempo(quando), [
      `# Fork annullato (figlio provvisorio ${figlio})`,
      '',
      ...intestazione(quando, opz.giorno),
      `- modello: ${opz.modello}`,
      `- segmento: ${opz.segmento?.trim() || 'non indicato'}`,
      '',
      '## Motivazione',
      '',
      opz.motivazione.trim(),
      '',
      '## Motivo dell\'annullamento',
      '',
      motivo,
      '',
      '## Changelog del figlio',
      '',
      opz.changelog.trim(),
      '',
    ].join('\n'))
    return motivo
  } catch (e) {
    return `${motivo} (e non è stato possibile scrivere la nota del fork annullato: ${e instanceof Error ? e.message : String(e)})`
  }
}

/**
 * Fork indipendente dal seme: copia pagina e documenti del padre in un nuovo ramo, poi il figlio
 * riceve la sua prima mutazione (`figlioHtml`) attraverso lo stesso gate di `applicaProposta`.
 * Se la mutazione fallisce il fork è annullato, l'id resta libero e il padre riceve
 * `lineage/<padre>/fork-annullati/<quando>.md` (motivazione, segmento, motivo, changelog del figlio).
 */
export async function forka(db: Client, opz: OpzioniFork): Promise<EsitoFork> {
  const padre = idValido(opz.padre) ? await getBranch(db, opz.padre) : null
  if (!padre) return { nato: false, motivo: `Il ramo padre «${opz.padre}» non esiste.` }
  if (padre.status !== 'alive') {
    return { nato: false, motivo: `Il ramo padre «${opz.padre}» non è vivo (stato: ${padre.status}).` }
  }
  const ammissione = segmentoAmmesso(opz.segmento, opz.segmenti ?? segmentiFork())
  if (!ammissione.ammesso) return { nato: false, motivo: ammissione.motivo }
  const vivi = await listAliveBranches(db)
  if (vivi.length >= MAX_RAMI_VIVI) {
    return { nato: false, motivo: `Ci sono già ${vivi.length} rami vivi (massimo ${MAX_RAMI_VIVI}).` }
  }
  const sorgente = path.join(dirRami(), padre.id)
  if (!fs.existsSync(path.join(sorgente, 'index.html'))) {
    return { nato: false, motivo: `Manca il seme del padre: ${path.join(sorgente, 'index.html')}.` }
  }

  const figlio = await prossimoId(db)
  const quando = new Date()
  const annulla = async (motivo: string, causa?: CausaRifiuto): Promise<EsitoFork> => {
    await annullaFork(db, figlio)
    const m = notaForkAnnullato(opz, quando, figlio, motivo)
    return causa ? { nato: false, motivo: m, causa } : { nato: false, motivo: m }
  }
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
      ...intestazione(quando, opz.giorno),
      `- segmento: ${opz.segmento?.trim() || 'non indicato'}`,
      '',
      '## Motivazione',
      '',
      opz.motivazione.trim(),
      '',
    ].join('\n'))
  } catch (e) {
    return annulla(`Creazione del figlio fallita: ${e instanceof Error ? e.message : String(e)}`, 'infrastruttura')
  }

  const applica = opz.applica ?? applicaProposta
  let esito
  try {
    esito = await applica(db, {
      id: figlio, propostaHtml: opz.figlioHtml, changelog: opz.changelog, digest: opz.digest,
      modello: opz.modello, base: opz.base, invito: opz.invito, pin: opz.pin, giorno: opz.giorno,
      gestisciSegnali: opz.gestisciSegnali,
    })
  } catch (e) {
    return annulla(`Mutazione del figlio non eseguibile: ${e instanceof Error ? e.message : String(e)}`, 'infrastruttura')
  }
  if (!esito.applicata) return annulla(`Mutazione del figlio rifiutata: ${esito.motivo}`, esito.causa)
  return { nato: true, figlio, generazione: esito.generazione }
}
