import { describe, it, expect, afterEach } from 'vitest'
import { initSchema } from '@/lib/kernel/db'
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

  it('initSchema non crea alcun ramo', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    const res = await client.execute('SELECT count(*) AS n FROM branches')
    expect(Number(res.rows[0].n)).toBe(0)
  })
})
