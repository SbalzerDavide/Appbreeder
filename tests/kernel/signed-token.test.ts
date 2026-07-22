import { afterEach, describe, expect, it } from 'vitest'
import { createInviteCookie, isValidInviteCookie } from '@/lib/kernel/invite'
import { createSessionCookieValue, verifySessionCookieValue } from '@/lib/kernel/session-token'

const saved = { ...process.env }
afterEach(() => { process.env = { ...saved } })

describe('cookie firmati', () => {
  it('accetta un invito emesso dal kernel e rifiuta cookie inventati o alterati', async () => {
    process.env.INVITE_CODE = 'invito-segreto'
    const token = await createInviteCookie()
    expect(await isValidInviteCookie(token)).toBe(true)
    expect(await isValidInviteCookie('1')).toBe(false)
    expect(await isValidInviteCookie(token.slice(0, -1) + 'x')).toBe(false)
  })

  it('estrae il bearer interno soltanto da una sessione firmata', async () => {
    process.env.SESSION_SECRET = 'segreto-sessione-lungo'
    const cookie = await createSessionCookieValue('bearer-casuale')
    expect(await verifySessionCookieValue(cookie)).toBe('bearer-casuale')
    expect(await verifySessionCookieValue('bearer-casuale')).toBeNull()
    expect(await verifySessionCookieValue(cookie + 'x')).toBeNull()
  })

  it('rifiuta la sessione se SESSION_SECRET manca', async () => {
    delete process.env.SESSION_SECRET
    await expect(createSessionCookieValue('bearer')).rejects.toThrow('SESSION_SECRET')
    expect(await verifySessionCookieValue('v1.bearer.firma')).toBeNull()
  })
})
