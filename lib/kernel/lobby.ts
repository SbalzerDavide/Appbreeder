import { createHash } from 'node:crypto'

// Permutazione deterministica: ordina per hash(seed + identità stabile dell'elemento).
// keyOf DEVE estrarre un'identità che non cambia tra rigenerazioni (es. l'id del ramo):
// l'ordine per utente resta così invariato quando mutano gli altri campi
// (es. current_generation a ogni bump notturno).
export function shuffleForUser<T>(items: T[], seed: string, keyOf: (item: T) => string): T[] {
  return items
    .map((item) => {
      const h = createHash('sha256').update(`${seed}:${keyOf(item)}`).digest('hex')
      return { item, key: h }
    })
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map((x) => x.item)
}
