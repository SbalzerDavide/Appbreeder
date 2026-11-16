// Frequenza di scrittura dei semi (spec §4.3): token bucket in memoria per (utente, ramo).
// In memoria = per istanza del server: è un freno contro i loop di un seme difettoso,
// non una garanzia globale.

export type OpzioniLimitatore = {
  /** gettoni massimi accumulabili (raffica consentita) */
  raffica?: number
  /** gettoni ricaricati al secondo */
  ricaricaAlSecondo?: number
  /** orologio in ms, iniettabile nei test */
  ora?: () => number
}

export type LimitatoreScritture = { consenti(chiave: string): boolean }

const POTATURA_OLTRE = 10_000

export function creaLimitatoreScritture(o: OpzioniLimitatore = {}): LimitatoreScritture {
  const raffica = o.raffica ?? 30
  const ricarica = o.ricaricaAlSecondo ?? 10
  const ora = o.ora ?? Date.now
  const secchi = new Map<string, { gettoni: number; t: number }>()

  function livello(s: { gettoni: number; t: number }, adesso: number): number {
    return Math.min(raffica, s.gettoni + ((adesso - s.t) / 1000) * ricarica)
  }

  return {
    consenti(chiave) {
      const adesso = ora()
      if (secchi.size > POTATURA_OLTRE) {
        // un secchio tornato pieno equivale a uno assente
        for (const [k, s] of secchi) if (livello(s, adesso) >= raffica) secchi.delete(k)
      }
      const s = secchi.get(chiave)
      const gettoni = s ? livello(s, adesso) : raffica
      if (gettoni < 1) {
        secchi.set(chiave, { gettoni, t: adesso })
        return false
      }
      secchi.set(chiave, { gettoni: gettoni - 1, t: adesso })
      return true
    },
  }
}
