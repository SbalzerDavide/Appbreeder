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
}
