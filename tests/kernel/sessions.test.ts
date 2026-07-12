import { describe, it, expect, afterEach } from 'vitest'
import { createHash } from 'node:crypto'
import { initSchema } from '@/lib/kernel/db'
import { createUser } from '@/lib/kernel/users'
import { createSession, getSession, touchSession, setSessionBranch } from '@/lib/kernel/sessions'
import { makeTestDb } from './helpers/testdb'

let teardown: (() => void) | null = null
afterEach(() => { teardown?.(); teardown = null })

const base = { sex: 'M', ageBand: '35-44', education: 'diploma', profession: 'tecnico/IT' }

async function setup() {
  const { client, cleanup } = await makeTestDb()
  await initSchema(client)
  const { id } = await createUser(client, { ...base, nickname: 'turing', pin: '1111' })
  return { client, cleanup, userId: id }
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

describe('sessions', () => {
  it('createSession + getSession: token grezzo in ingresso, id hashato in riga', async () => {
    const { client, cleanup, userId } = await setup(); teardown = cleanup
    const token = await createSession(client, userId)
    const s = await getSession(client, token)
    expect(s?.user_id).toBe(userId)
    expect(s?.branch_id).toBeNull()
    // Il token grezzo non è mai memorizzato: la riga porta solo il suo hash SHA-256.
    expect(s?.id).not.toBe(token)
    expect(s?.id).toBe(sha256(token))
    const raw = await client.execute({ sql: 'SELECT id FROM sessions WHERE id = ?', args: [token] })
    expect(raw.rows).toHaveLength(0)
  })

  it('setSessionBranch imposta ramo e generazione (riceve l\'id già hashato)', async () => {
    const { client, cleanup, userId } = await setup(); teardown = cleanup
    const token = await createSession(client, userId)
    const before = await getSession(client, token)
    await setSessionBranch(client, before!.id, 'rosso', 0)
    const s = await getSession(client, token)
    expect(s?.branch_id).toBe('rosso')
    expect(s?.generation).toBe(0)
  })

  it('touchSession aggiorna last_seen_at (riceve l\'id già hashato)', async () => {
    const { client, cleanup, userId } = await setup(); teardown = cleanup
    const token = await createSession(client, userId)
    const session = await getSession(client, token)
    const before = await client.execute({ sql: 'SELECT last_seen_at FROM sessions WHERE id = ?', args: [session!.id] })
    await new Promise((r) => setTimeout(r, 5))
    await touchSession(client, session!.id)
    const after = await client.execute({ sql: 'SELECT last_seen_at FROM sessions WHERE id = ?', args: [session!.id] })
    expect(Number(after.rows[0].last_seen_at)).toBeGreaterThanOrEqual(Number(before.rows[0].last_seen_at))
  })

  it('getSession ritorna null per token sconosciuto', async () => {
    const { client, cleanup } = await setup(); teardown = cleanup
    expect(await getSession(client, 'nope')).toBeNull()
  })

  it('getSession con l\'HASH come input non trova nulla (non è il bearer)', async () => {
    const { client, cleanup, userId } = await setup(); teardown = cleanup
    const token = await createSession(client, userId)
    // Chi ruba il DB conosce solo l'hash: usarlo come cookie non deve funzionare.
    expect(await getSession(client, sha256(token))).toBeNull()
  })
})
