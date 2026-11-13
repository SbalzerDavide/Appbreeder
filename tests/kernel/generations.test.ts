import { describe, it, expect, afterEach } from 'vitest'
import { initSchema } from '@/lib/kernel/db'
import { listGenerations } from '@/lib/kernel/generations'
import { makeTestDb } from './helpers/testdb'

let teardown: (() => void) | null = null
afterEach(() => { teardown?.(); teardown = null })

describe('generations', () => {
  it('listGenerations ritorna la generazione 0 del seme', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    await client.batch([
      { sql: `INSERT INTO branches (id, status, parent_id, born_generation, current_generation, created_at)
              VALUES ('rosso', 'alive', NULL, 0, 0, 1)`, args: [] },
      { sql: `INSERT INTO generations (branch_id, number, model, changelog, created_at)
              VALUES ('rosso', 0, 'seed', 'Seme iniziale', 1)`, args: [] },
    ], 'write')
    const gens = await listGenerations(client)
    expect(gens).toHaveLength(1)
    expect(gens[0]).toMatchObject({ branch_id: 'rosso', number: 0, model: 'seed', status: 'alive' })
  })
})
