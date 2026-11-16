import { describe, it, expect } from 'vitest'
import { config } from '@/middleware'

// Il matcher di Next è un percorso con un gruppo regex: lo valutiamo come regex ancorata.
const passaDalMiddleware = (path: string) => config.matcher.some((m) => new RegExp(`^${m}$`).test(path))

describe('matcher del middleware', () => {
  it('lascia fuori gli asset pubblici del kernel', () => {
    expect(passaDalMiddleware('/kernel/cliente.js')).toBe(false)
    expect(passaDalMiddleware('/kernel/font.css')).toBe(false)
    expect(passaDalMiddleware('/kernel/font/inter-latin-400.woff2')).toBe(false)
  })

  it('lascia fuori API e asset di Next', () => {
    expect(passaDalMiddleware('/api/telemetry')).toBe(false)
    expect(passaDalMiddleware('/_next/static/x.js')).toBe(false)
  })

  it('protegge pagine e rami, anche con prefissi simili alle esclusioni', () => {
    expect(passaDalMiddleware('/b/rosso')).toBe(true)
    expect(passaDalMiddleware('/lobby')).toBe(true)
    expect(passaDalMiddleware('/kernelx')).toBe(true)
    expect(passaDalMiddleware('/apice')).toBe(true)
  })
})
