import { createClient, type Client } from '@libsql/client'
import { KERNEL_DDL } from './schema'
import { esperimentoAttivo, urlDb } from './esperimento'

let singleton: Client | null = null

/** Senza URL esplicito: il `kernel.db` dell'esperimento attivo, altrimenti `TURSO_KERNEL_URL`. */
export function createKernelClient(url?: string, authToken?: string): Client {
  if (url === undefined) {
    const e = esperimentoAttivo()
    if (e) return createClient({ url: urlDb(e.radice) })
  }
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
