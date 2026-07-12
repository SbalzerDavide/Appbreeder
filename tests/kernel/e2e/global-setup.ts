import { createClient } from '@libsql/client'
import { mkdirSync, rmSync } from 'node:fs'
import { initSchema } from '../../../lib/kernel/db'

export default async function globalSetup() {
  rmSync('./.test-tmp', { recursive: true, force: true })
  mkdirSync('./.test-tmp', { recursive: true })
  const client = createClient({ url: 'file:./.test-tmp/e2e-kernel.db' })
  await initSchema(client)
  client.close()
}
