import { describe, it, expect } from 'vitest'
import { destinazioneHome } from '@/lib/kernel/home'
import type { BranchRow } from '@/lib/kernel/branches'

const ramo = (id: string): BranchRow => ({ id, status: 'alive', current_generation: 0, parent_id: null })

describe('destinazioneHome', () => {
  it('nessun ramo: vuoto', () => {
    expect(destinazioneHome([])).toEqual({ tipo: 'vuoto' })
  })
  it('un ramo: ramo', () => {
    expect(destinazioneHome([ramo('blu')])).toEqual({ tipo: 'ramo', id: 'blu' })
  })
  it('più rami: lobby', () => {
    expect(destinazioneHome([ramo('blu'), ramo('verde')])).toEqual({ tipo: 'lobby' })
  })
})
