import { createClient, type Client } from '@libsql/client'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'

export async function makeTestDb(): Promise<{ client: Client; cleanup: () => void }> {
  const file = join(tmpdir(), `exp-${randomUUID()}.db`)
  const client = createClient({ url: `file:${file}` })
  return {
    client,
    cleanup: () => {
      client.close()
      for (const suffix of ['', '-shm', '-wal']) {
        try { rmSync(`${file}${suffix}`, { force: true }) } catch {}
      }
    },
  }
}
