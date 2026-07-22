import { afterEach, describe, expect, it } from 'vitest'
import { initSchema } from '@/lib/kernel/db'
import {
  clearLoginAttempts, consumeLoginAttempt, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS,
} from '@/lib/kernel/login-rate-limit'
import { makeTestDb } from './helpers/testdb'

let teardown: (() => void) | null = null
afterEach(() => { teardown?.(); teardown = null })

describe('login rate limit', () => {
  it('consente cinque tentativi e blocca atomicamente il sesto', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    const results = await Promise.all(
      Array.from({ length: LOGIN_MAX_ATTEMPTS + 1 }, () => consumeLoginAttempt(client, 'Ada', 100_000))
    )
    expect(results.filter(Boolean)).toHaveLength(LOGIN_MAX_ATTEMPTS)
    expect(results.filter((allowed) => !allowed)).toHaveLength(1)
  })

  it('normalizza il nickname e riparte dopo la finestra', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    for (let i = 0; i < LOGIN_MAX_ATTEMPTS; i++) {
      expect(await consumeLoginAttempt(client, i % 2 ? ' ADA ' : 'ada', 200_000 + i)).toBe(true)
    }
    expect(await consumeLoginAttempt(client, 'Ada', 200_100)).toBe(false)
    expect(await consumeLoginAttempt(client, 'ada', 200_000 + LOGIN_WINDOW_MS + 1)).toBe(true)
  })

  it('un login riuscito azzera il contatore', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    await consumeLoginAttempt(client, 'Ada', 300_000)
    await clearLoginAttempts(client, 'ada')
    for (let i = 0; i < LOGIN_MAX_ATTEMPTS; i++) {
      expect(await consumeLoginAttempt(client, 'ADA', 300_100 + i)).toBe(true)
    }
  })
})
