import { describe, it, expect, afterEach } from 'vitest'
import { initSchema, seedGenesis } from '@/lib/kernel/db'
import { makeTestDb } from './helpers/testdb'

let teardown: (() => void) | null = null
afterEach(() => { teardown?.(); teardown = null })

describe('schema kernel', () => {
  it('initSchema crea le tabelle attese', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    const res = await client.execute(
      "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
    )
    const names = res.rows.map((r) => r.name)
    expect(names).toEqual(
      expect.arrayContaining(['branches', 'events', 'generations', 'login_attempts', 'sessions', 'users'])
    )
  })

  it('seedGenesis crea il ramo rosso e la generazione 0, idempotente', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    await seedGenesis(client) // seconda chiamata: non deve duplicare
    const branches = await client.execute('SELECT id, status, current_generation FROM branches')
    expect(branches.rows).toHaveLength(1)
    expect(branches.rows[0].id).toBe('rosso')
    expect(branches.rows[0].status).toBe('alive')
    expect(Number(branches.rows[0].current_generation)).toBe(0)
    const gens = await client.execute('SELECT branch_id, number, model FROM generations')
    expect(gens.rows).toHaveLength(1)
    expect(gens.rows[0].number).toBe(0)
    expect(gens.rows[0].model).toBe('seed')
  })
})
