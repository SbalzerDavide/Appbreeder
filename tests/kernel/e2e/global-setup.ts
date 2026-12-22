import { createClient } from '@libsql/client'
import { mkdirSync, rmSync } from 'node:fs'
import { initSchema } from '../../../lib/kernel/db'
import { semina } from '../../../lib/kernel/semi/semina'

// Gira nel processo di Playwright, non nel webServer: l'env di playwright.config.ts
// (webServer.env) qui non arriva, quindi si impostano a mano gli stessi valori.
const E2E_DB = 'file:./.test-tmp/e2e-kernel.db'

export default async function globalSetup() {
  process.env.TURSO_KERNEL_URL = E2E_DB
  process.env.RAMI_DIR = './.test-tmp/rami'
  process.env.LINEAGE_DIR = './.test-tmp/lineage'
  process.env.ESPERIMENTO = ''

  rmSync('./.test-tmp', { recursive: true, force: true })
  mkdirSync('./.test-tmp', { recursive: true })
  const client = createClient({ url: E2E_DB })
  try {
    await initSchema(client)
    // Unico ramo vivo: la home porta dritta al seme. Il primo id libero del pool è «rosso».
    const { id } = await semina(client, { percorso: 'semi/esempio' })
    if (id !== 'rosso') throw new Error(`Seme di esempio piantato come «${id}», atteso «rosso».`)
  } finally {
    client.close()
  }
}
