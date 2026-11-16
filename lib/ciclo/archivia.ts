import fs from 'node:fs'
import path from 'node:path'
import type { Client } from '@libsql/client'
import { SONDA } from './sonda'
import { dirLineage, idValido } from '../kernel/semi/percorsi'

const GIORNO_MS = 86_400_000

/** Archivia un ramo: stato, data e `lineage/<id>/ARCHIVIATO.md` col motivo. */
export async function archivia(db: Client, id: string, motivo: string): Promise<void> {
  if (!idValido(id)) throw new Error(`id di ramo non valido: «${id}».`)
  const ora = Date.now()
  const r = await db.execute({
    sql: `UPDATE branches SET status = 'archived', archived_at = ? WHERE id = ? AND status = 'alive'`,
    args: [ora, id],
  })
  if (r.rowsAffected === 0) throw new Error(`Il ramo «${id}» non esiste o non è vivo.`)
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
 * nella finestra `[ora - giorni, ora]`.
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
  return r.rows.map((x) => String(x.id))
}
