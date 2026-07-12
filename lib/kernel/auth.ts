import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

const KEYLEN = 64
// Parametri scrypt espliciti (default Node odierni, fissati per stabilità futura):
// cambiare questi valori invalida gli hash esistenti.
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 } as const

export function hashPin(pin: string): { hash: string; salt: string } {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(pin, salt, KEYLEN, SCRYPT_PARAMS).toString('hex')
  return { hash, salt }
}

export function verifyPin(pin: string, hash: string, salt: string): boolean {
  const candidate = scryptSync(pin, salt, KEYLEN, SCRYPT_PARAMS)
  const known = Buffer.from(hash, 'hex')
  if (candidate.length !== known.length) return false
  return timingSafeEqual(candidate, known)
}
