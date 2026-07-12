import type { Client } from '@libsql/client'

export type BranchRow = {
  id: string
  status: string
  current_generation: number
  parent_id: string | null
}

function toBranch(r: Record<string, unknown>): BranchRow {
  return {
    id: String(r.id),
    status: String(r.status),
    current_generation: Number(r.current_generation),
    parent_id: r.parent_id === null ? null : String(r.parent_id),
  }
}

export async function listAliveBranches(client: Client): Promise<BranchRow[]> {
  const res = await client.execute(
    `SELECT id, status, current_generation, parent_id
     FROM branches WHERE status = 'alive' ORDER BY created_at`
  )
  return res.rows.map((r) => toBranch(r as Record<string, unknown>))
}

export async function getBranch(client: Client, id: string): Promise<BranchRow | null> {
  const res = await client.execute({
    sql: `SELECT id, status, current_generation, parent_id FROM branches WHERE id = ?`,
    args: [id],
  })
  if (res.rows.length === 0) return null
  return toBranch(res.rows[0] as Record<string, unknown>)
}
