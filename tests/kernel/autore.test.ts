import { describe, it, expect, beforeEach } from 'vitest'
import { autoreOpaco } from '@/lib/kernel/autore'

describe('autoreOpaco', () => {
  beforeEach(() => { process.env.SESSION_SECRET = 'segreto-di-test-lungo' })

  it('è stabile, di 16 caratteri base64url e non espone lo user id', async () => {
    const a = await autoreOpaco('utente-1')
    expect(a).toMatch(/^[A-Za-z0-9_-]{16}$/)
    expect(await autoreOpaco('utente-1')).toBe(a)
    expect(a).not.toContain('utente-1')
  })
  it('utenti diversi danno valori diversi', async () => {
    expect(await autoreOpaco('u1')).not.toBe(await autoreOpaco('u2'))
  })
  it('cambia con SESSION_SECRET', async () => {
    const a = await autoreOpaco('u1')
    process.env.SESSION_SECRET = 'altro-segreto-lungo'
    expect(await autoreOpaco('u1')).not.toBe(a)
  })
  it('senza SESSION_SECRET fallisce', async () => {
    delete process.env.SESSION_SECRET
    await expect(autoreOpaco('u1')).rejects.toThrow('SESSION_SECRET')
  })
})
