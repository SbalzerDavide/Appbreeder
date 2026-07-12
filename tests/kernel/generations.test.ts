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
    const gens = await listGenerations(client)
    expect(gens).toHaveLength(1)
    expect(gens[0]).toMatchObject({ branch_id: 'rosso', number: 0, model: 'seed', status: 'alive' })
  })
})
