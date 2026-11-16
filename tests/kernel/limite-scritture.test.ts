import { describe, it, expect } from 'vitest'
import { creaLimitatoreScritture } from '@/lib/kernel/limite-scritture'

describe('limitatore di scritture', () => {
  it('default: raffica 30, poi 10 al secondo; la ricarica non supera la raffica', () => {
    let t = 0
    const l = creaLimitatoreScritture({ ora: () => t })
    for (let i = 0; i < 30; i++) expect(l.consenti('a')).toBe(true)
    expect(l.consenti('a')).toBe(false)
    t += 1000
    for (let i = 0; i < 10; i++) expect(l.consenti('a')).toBe(true)
    expect(l.consenti('a')).toBe(false)
    t += 60_000
    for (let i = 0; i < 30; i++) expect(l.consenti('a')).toBe(true)
    expect(l.consenti('a')).toBe(false)
  })

  it('i secchi tornati pieni vengono potati senza cambiare il comportamento', () => {
    let t = 0
    const l = creaLimitatoreScritture({ raffica: 1, ricaricaAlSecondo: 1, ora: () => t })
    for (let i = 0; i <= 10_001; i++) l.consenti(`k${i}`)
    expect(l.consenti('k0')).toBe(false)
    t += 1000
    expect(l.consenti('nuova')).toBe(true) // qui avviene la potatura
    expect(l.consenti('k0')).toBe(true)
    expect(l.consenti('k0')).toBe(false)
  })
})
