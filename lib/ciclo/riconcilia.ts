import fs from 'node:fs'
import path from 'node:path'
import type { Client } from '@libsql/client'
import { listAliveBranches } from '../kernel/branches'
import { dirLineage, dirRami, idValido } from '../kernel/semi/percorsi'
import { annullaFork } from './fork'

export type AzioneRiconcilia =
  | { ramo: string; azione: 'rollback'; da: number; a: number }
  | { ramo: string; azione: 'riallineato'; generazione: number }
  | { ramo: string; azione: 'fork annullato'; motivo: string }
  | { ramo: string; azione: 'non riconciliabile'; motivo: string }

/** Generazioni `≤ max` con `lineage/<id>/gen-<N>/index.html` nel checkout, la più alta. */
function piuAltaPresente(id: string, max: number): number | null {
  const dir = path.join(dirLineage(), id)
  if (!fs.existsSync(dir)) return null
  let alta: number | null = null
  for (const nome of fs.readdirSync(dir)) {
    const m = /^gen-(\d+)$/.exec(nome)
    if (!m) continue
    const n = Number(m[1])
    if (n > max || (alta !== null && n <= alta)) continue
    if (fs.existsSync(path.join(dir, nome, 'index.html'))) alta = n
  }
  return alta
}

/**
 * Riallinea il DB al checkout all'inizio di una notte. In cloud una notte registra le generazioni
 * nel DB (Turso) e poi le pubblica con commit e push: se il push fallisce il DB resta avanti
 * rispetto alla repo. Per ogni ramo vivo alla generazione N:
 *
 * - figlio di fork senza `rami/<id>/index.html`, o senza alcuna generazione nella lineage (il
 *   fork non è mai stato pubblicato): annullato con `annullaFork`;
 * - `lineage/<id>/gen-N/index.html` assente: il DB torna alla generazione più alta presente
 *   (righe `generations` sopra cancellate, `current_generation` aggiornata) e `rami/<id>/index.html`
 *   torna quella della lineage;
 * - generazione presente ma file vivo diverso (applicazione interrotta): il file vivo torna
 *   quello della lineage;
 * - ramo radice senza alcuna generazione nella lineage: lasciato com'è e segnalato.
 */
export async function riconcilia(db: Client): Promise<AzioneRiconcilia[]> {
  const azioni: AzioneRiconcilia[] = []
  for (const ramo of await listAliveBranches(db)) {
    const id = ramo.id
    if (!idValido(id)) continue
    const N = ramo.current_generation
    const viva = path.join(dirRami(), id, 'index.html')
    const G = piuAltaPresente(id, N)

    if (ramo.parent_id !== null && (!fs.existsSync(viva) || G === null)) {
      const motivo = !fs.existsSync(viva)
        ? `figlio di ${ramo.parent_id} senza ${path.join('rami', id, 'index.html')} nel checkout`
        : `figlio di ${ramo.parent_id} senza generazioni nella lineage: fork mai pubblicato`
      await annullaFork(db, id)
      azioni.push({ ramo: id, azione: 'fork annullato', motivo })
      continue
    }
    if (G === null) {
      azioni.push({ ramo: id, azione: 'non riconciliabile', motivo: `nessuna generazione ≤ ${N} in ${path.join('lineage', id)}` })
      continue
    }

    const atteso = fs.readFileSync(path.join(dirLineage(), id, `gen-${G}`, 'index.html'))
    const attuale = fs.existsSync(viva) ? fs.readFileSync(viva) : null
    const scriviViva = () => {
      fs.mkdirSync(path.dirname(viva), { recursive: true })
      fs.writeFileSync(viva, atteso)
    }
    if (G < N) {
      await db.batch(
        [
          { sql: 'DELETE FROM generations WHERE branch_id = ? AND number > ?', args: [id, G] },
          { sql: 'UPDATE branches SET current_generation = ? WHERE id = ?', args: [G, id] },
        ],
        'write'
      )
      if (!attuale || !attuale.equals(atteso)) scriviViva()
      azioni.push({ ramo: id, azione: 'rollback', da: N, a: G })
    } else if (!attuale || !attuale.equals(atteso)) {
      scriviViva()
      azioni.push({ ramo: id, azione: 'riallineato', generazione: G })
    }
  }
  return azioni
}
