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

  it('seedGenesis crea i rami di genesi (rosso e viola) a gen 0, idempotente', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    await seedGenesis(client) // seconda chiamata: non deve duplicare
    const branches = await client.execute('SELECT id, status, current_generation FROM branches ORDER BY id')
    expect(branches.rows.map((r) => r.id)).toEqual(['rosso', 'viola'])
    for (const row of branches.rows) {
      expect(row.status).toBe('alive')
      expect(Number(row.current_generation)).toBe(0)
    }
    const gens = await client.execute('SELECT branch_id, number, model FROM generations ORDER BY branch_id')
    expect(gens.rows.map((r) => r.branch_id)).toEqual(['rosso', 'viola'])
    for (const row of gens.rows) {
      expect(row.number).toBe(0)
      expect(row.model).toBe('seed')
    }
  })

  it('seedGenesis aggiunge solo i rami mancanti, senza toccare gli esistenti', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    // simula il DB reale: rosso avanti di generazioni, viola non ancora nato
    await client.execute("UPDATE branches SET current_generation = 15 WHERE id = 'rosso'")
    await client.execute("DELETE FROM generations WHERE branch_id = 'viola'")
    await client.execute("DELETE FROM branches WHERE id = 'viola'")
    await seedGenesis(client)
    const rosso = await client.execute("SELECT current_generation FROM branches WHERE id = 'rosso'")
    expect(Number(rosso.rows[0].current_generation)).toBe(15)
    const viola = await client.execute("SELECT current_generation FROM branches WHERE id = 'viola'")
    expect(Number(viola.rows[0].current_generation)).toBe(0)
  })
})
