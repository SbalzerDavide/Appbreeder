import { describe, it, expect } from 'vitest'
import { hashPin, verifyPin } from '@/lib/kernel/auth'

describe('auth PIN', () => {
  it('verifyPin accetta il PIN corretto', () => {
    const { hash, salt } = hashPin('1234')
    expect(verifyPin('1234', hash, salt)).toBe(true)
  })
  it('verifyPin rifiuta il PIN sbagliato', () => {
    const { hash, salt } = hashPin('1234')
    expect(verifyPin('0000', hash, salt)).toBe(false)
  })
  it('salt diversi producono hash diversi per lo stesso PIN', () => {
    const a = hashPin('1234'); const b = hashPin('1234')
    expect(a.hash).not.toBe(b.hash)
  })
  it('verifyPin con hash malformato/corto ritorna false senza lanciare', () => {
    // La guardia sulla lunghezza deve scattare prima di timingSafeEqual (che lancerebbe).
    expect(verifyPin('1234', 'abcd', 'salt-qualsiasi')).toBe(false)
    expect(verifyPin('1234', '', 'salt-qualsiasi')).toBe(false)
    expect(verifyPin('1234', 'zz-non-esadecimale', 'salt')).toBe(false)
  })
})
