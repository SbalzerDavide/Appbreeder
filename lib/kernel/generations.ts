import type { Client } from '@libsql/client'

export type GenerationRow = {
  id: number
  branch_id: string
  number: number
  model: string
  changelog: string | null
  deploy_url: string | null
  status: string
  created_at: number
}

export async function listGenerations(client: Client): Promise<GenerationRow[]> {
  const res = await client.execute(
    `SELECT id, branch_id, number, model, changelog, deploy_url, status, created_at
     FROM generations ORDER BY created_at DESC, id DESC`
  )
  return res.rows.map((r) => ({
    id: Number(r.id),
    branch_id: String(r.branch_id),
    number: Number(r.number),
    model: String(r.model),
    changelog: r.changelog === null ? null : String(r.changelog),
    deploy_url: r.deploy_url === null ? null : String(r.deploy_url),
    status: String(r.status),
    created_at: Number(r.created_at),
  }))
}
