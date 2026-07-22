import { describe, expect, it } from 'vitest'
import { branchIdFromPath } from '@/lib/kernel/branch-path'

describe('branchIdFromPath', () => {
  it('estrae soltanto id da path locali sotto /b', () => {
    expect(branchIdFromPath('/b/rosso')).toBe('rosso')
    expect(branchIdFromPath('/b/blu/impostazioni')).toBe('blu')
    expect(branchIdFromPath('/b/ramo-2')).toBe('ramo-2')
    expect(branchIdFromPath('/b/../admin')).toBeNull()
    expect(branchIdFromPath('/altro/b/rosso')).toBeNull()
    expect(branchIdFromPath(undefined)).toBeNull()
  })
})
