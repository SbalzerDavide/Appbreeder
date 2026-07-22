import { describe, it, expect, afterEach } from 'vitest'
import { initSchema } from '@/lib/kernel/db'
import { listAliveBranches, getBranch } from '@/lib/kernel/branches'
import { makeTestDb } from './helpers/testdb'

let teardown: (() => void) | null = null
afterEach(() => { teardown?.(); teardown = null })

describe('branches', () => {
  it('listAliveBranches ritorna solo i rami alive', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client) // seed: rosso e viola alive
    await client.execute({
      sql: `INSERT INTO branches (id, status, born_generation, current_generation, created_at)
            VALUES ('blu', 'archived', 3, 5, ?)`,
      args: [Date.now()],
    })
    const alive = await listAliveBranches(client)
    expect(alive.map((b) => b.id).sort()).toEqual(['rosso', 'viola'])
  })

  it('getBranch ritorna il ramo con la generazione corrente', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    const b = await getBranch(client, 'rosso')
    expect(b?.current_generation).toBe(0)
    expect(await getBranch(client, 'inesistente')).toBeNull()
  })
})
