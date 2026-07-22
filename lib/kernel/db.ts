import { createClient, type Client } from '@libsql/client'
import { KERNEL_DDL } from './schema'

let singleton: Client | null = null

export function createKernelClient(url?: string, authToken?: string): Client {
  const resolvedUrl = url ?? process.env.TURSO_KERNEL_URL
  if (!resolvedUrl) throw new Error('TURSO_KERNEL_URL non impostata')
  return createClient({ url: resolvedUrl, authToken: authToken ?? process.env.TURSO_KERNEL_TOKEN })
}

export function getDb(): Client {
  if (!singleton) singleton = createKernelClient()
  return singleton
}

export async function initSchema(client: Client): Promise<void> {
  await client.executeMultiple(KERNEL_DDL)
  await seedGenesis(client)
}

const GENESI = [
  { id: 'rosso', changelog: 'Seme iniziale: 3 elementi neutri.' },
  { id: 'viola', changelog: 'Seme: la fune — due zone, un ago, la striscia dei giorni.' },
]

export async function seedGenesis(client: Client): Promise<void> {
  const now = Date.now()
  for (const seme of GENESI) {
    const existing = await client.execute({
      sql: 'SELECT id FROM branches WHERE id = ?',
      args: [seme.id],
    })
    if (existing.rows.length > 0) continue
    await client.batch(
      [
        {
          sql: `INSERT INTO branches (id, status, parent_id, born_generation, current_generation, created_at)
                VALUES (?, 'alive', NULL, 0, 0, ?)`,
          args: [seme.id, now],
        },
        {
          sql: `INSERT INTO generations (branch_id, number, model, changelog, created_at)
                VALUES (?, 0, 'seed', ?, ?)`,
          args: [seme.id, seme.changelog, now],
        },
      ],
      'write'
    )
  }
}
