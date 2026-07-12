import { describe, it, expect } from 'vitest'
import { shuffleForUser } from '@/lib/kernel/lobby'

const identity = (s: string) => s

describe('shuffleForUser', () => {
  const items = ['rosso', 'blu', 'verde', 'giallo']

  it('è deterministico per lo stesso seed', () => {
    expect(shuffleForUser(items, 'utente-1', identity)).toEqual(shuffleForUser(items, 'utente-1', identity))
  })
  it('produce una permutazione (stessi elementi)', () => {
    const out = shuffleForUser(items, 'utente-1', identity)
    expect([...out].sort()).toEqual([...items].sort())
    expect(out).toHaveLength(items.length)
  })
  it('seed diversi danno ordini diversi (dipendenza dal seed)', () => {
    const manyItems = ['rosso', 'blu', 'verde', 'giallo', 'viola']
    const orders = Array.from({ length: 10 }, (_, i) =>
      JSON.stringify(shuffleForUser(manyItems, `user-${i}`, identity))
    )
    const distinctOrders = new Set(orders)
    // almeno due seed diversi devono produrre ordini diversi tra loro
    expect(distinctOrders.size).toBeGreaterThan(1)
  })
  it('non muta l\'array in ingresso', () => {
    const copy = [...items]
    shuffleForUser(items, 'x', identity)
    expect(items).toEqual(copy)
  })
  it('l\'ordine NON cambia quando muta solo current_generation (identità stabile via keyOf)', () => {
    const gen0 = [
      { id: 'rosso', current_generation: 0 },
      { id: 'blu', current_generation: 0 },
      { id: 'verde', current_generation: 0 },
      { id: 'giallo', current_generation: 0 },
    ]
    // Bump notturno: stessi rami, generazioni diverse.
    const gen7 = gen0.map((b, i) => ({ ...b, current_generation: 7 + i }))
    const keyOf = (b: { id: string }) => b.id
    const order0 = shuffleForUser(gen0, 'utente-1', keyOf).map((b) => b.id)
    const order7 = shuffleForUser(gen7, 'utente-1', keyOf).map((b) => b.id)
    expect(order7).toEqual(order0)
  })
})
