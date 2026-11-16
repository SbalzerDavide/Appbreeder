import fs from 'node:fs'
import path from 'node:path'
import type { Client } from '@libsql/client'
import { getBranch } from '../kernel/branches'
import { SONDA } from './sonda'
import { dirLineage, idValido } from '../kernel/semi/percorsi'

const GIORNO_MS = 86_400_000

/**
 * Archivia un ramo: stato, data e `lineage/<id>/ARCHIVIATO.md` col motivo. Non archivia mai
 * l'ultimo ramo vivo (l'esperimento resterebbe senza pagina): in quel caso lancia un errore.
 */
export async function archivia(db: Client, id: string, motivo: string): Promise<void> {
  if (!idValido(id)) throw new Error(`id di ramo non valido: «${id}».`)
  const ora = Date.now()
  // Un solo statement: il conteggio dei vivi e l'aggiornamento non si separano.
  const r = await db.execute({
    sql: `UPDATE branches SET status = 'archived', archived_at = ?
          WHERE id = ? AND status = 'alive'
            AND (SELECT COUNT(*) FROM branches WHERE status = 'alive') > 1`,
    args: [ora, id],
  })
  if (r.rowsAffected === 0) {
    const ramo = await getBranch(db, id)
    if (ramo?.status === 'alive') {
      throw new Error(`Il ramo «${id}» è l'ultimo ramo vivo: non si archivia.`)
    }
    throw new Error(`Il ramo «${id}» non esiste o non è vivo.`)
  }
  const dir = path.join(dirLineage(), id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'ARCHIVIATO.md'), [
    `# ${id} archiviato`,
    '',
    `- quando: ${new Date(ora).toISOString()}`,
    '',
    '## Motivo',
    '',
    motivo.trim(),
    '',
  ].join('\n'))
}

/**
 * Rami vivi nati da almeno `giorni` giorni e senza eventi (di utenti veri, sonda esclusa)
 * nella finestra `[ora - giorni, ora]`. Se lo sarebbero tutti i rami vivi, ne resta fuori uno:
 * quello con l'ultimo evento più recente (a parità, il più giovane), perché `archivia` non
 * archivia mai l'ultimo ramo vivo.
 */
export async function inattivi(db: Client, { giorni, ora }: { giorni: number; ora: number }): Promise<string[]> {
  const da = ora - giorni * GIORNO_MS
  const r = await db.execute({
    sql: `SELECT b.id FROM branches b
          WHERE b.status = 'alive' AND b.created_at <= ?
            AND NOT EXISTS (
              SELECT 1 FROM events e JOIN users u ON u.id = e.user_id
              WHERE e.branch_id = b.id AND u.nickname <> ? AND e.created_at > ?)
          ORDER BY b.created_at, b.id`,
    args: [da, SONDA, da],
  })
  const ids = r.rows.map((x) => String(x.id))
  if (ids.length === 0) return ids
  const vivi = await db.execute({
    sql: `SELECT b.id,
            (SELECT MAX(e.created_at) FROM events e JOIN users u ON u.id = e.user_id
             WHERE e.branch_id = b.id AND u.nickname <> ?) AS ultimo
          FROM branches b WHERE b.status = 'alive'
          ORDER BY COALESCE(ultimo, -1) DESC, b.created_at DESC, b.id DESC`,
    args: [SONDA],
  })
  if (ids.length < vivi.rows.length) return ids
  const resta = String(vivi.rows[0].id)
  return ids.filter((id) => id !== resta)
}
