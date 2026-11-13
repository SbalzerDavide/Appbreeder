import type { Client } from '@libsql/client'

export const POOL_ID: readonly string[] = [
  'rosso', 'blu', 'verde', 'giallo', 'viola', 'arancio', 'azzurro', 'rosa', 'grigio', 'marrone',
]

/** Primo id del pool mai usato in `branches` (qualunque stato), poi `ramo-<n>`. */
export async function prossimoId(db: Client): Promise<string> {
  const res = await db.execute(`SELECT id FROM branches`)
  const usati = new Set(res.rows.map((r) => String(r.id)))
  for (const id of POOL_ID) if (!usati.has(id)) return id
  let n = 1
  while (usati.has(`ramo-${n}`)) n++
  return `ramo-${n}`
}
