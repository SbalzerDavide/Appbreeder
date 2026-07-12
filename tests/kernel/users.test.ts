import { describe, it, expect, afterEach } from 'vitest'
import { initSchema } from '@/lib/kernel/db'
import { createUser, getUserByNickname, NicknameTakenError, InvalidDemographicsError } from '@/lib/kernel/users'
import { verifyPin } from '@/lib/kernel/auth'
import { makeTestDb } from './helpers/testdb'

let teardown: (() => void) | null = null
afterEach(() => { teardown?.(); teardown = null })

const base = { sex: 'F', ageBand: '25-34', education: 'laurea triennale', profession: 'studente' }

describe('users', () => {
  it('createUser crea un utente recuperabile con PIN verificabile', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    const { id } = await createUser(client, { ...base, nickname: 'ada', pin: '1234' })
    expect(id).toBeTruthy()
    const row = await getUserByNickname(client, 'ada')
    expect(row?.nickname).toBe('ada')
    expect(verifyPin('1234', row!.pin_hash, row!.pin_salt)).toBe(true)
  })

  it('nickname duplicato lancia NicknameTakenError', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    await createUser(client, { ...base, nickname: 'ada', pin: '1234' })
    await expect(createUser(client, { ...base, nickname: 'ada', pin: '9999' }))
      .rejects.toBeInstanceOf(NicknameTakenError)
  })

  it('getUserByNickname ritorna null se assente', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    expect(await getUserByNickname(client, 'nessuno')).toBeNull()
  })

  it('createUser con valore demografico non in lista lancia InvalidDemographicsError e non inserisce righe', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    await expect(
      createUser(client, { ...base, sex: 'altro-valore-libero', nickname: 'ada', pin: '1234' })
    ).rejects.toBeInstanceOf(InvalidDemographicsError)
    expect(await getUserByNickname(client, 'ada')).toBeNull()
  })
})
