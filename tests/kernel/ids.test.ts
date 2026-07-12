import { describe, it, expect } from 'vitest'
import { newId, newToken } from '@/lib/kernel/ids'

describe('ids', () => {
  it('newId genera UUID distinti in formato v4', () => {
    const a = newId(); const b = newId()
    expect(a).not.toBe(b)
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
  it('newToken genera token url-safe distinti', () => {
    const a = newToken(); const b = newToken()
    expect(a).not.toBe(b)
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(a.length).toBeGreaterThanOrEqual(24)
  })
})
