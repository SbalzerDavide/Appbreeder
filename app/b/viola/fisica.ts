// Fisica della fune: costanti e funzioni pure, senza IO.
// PASSO ed EMIVITA_MS sono le leve pronte per l'amplificazione notturna.

export const PASSO = 4
export const LIMITE = 100
export const EMIVITA_MS = 6 * 60 * 60 * 1000

// Valore decaduto esponenzialmente dall'istante `da` all'istante `a`.
export function decadi(valore: number, da: number, a: number): number {
  if (a <= da) return valore
  return valore * Math.pow(0.5, (a - da) / EMIVITA_MS)
}

// Applica una spinta di ±PASSO, clampata a ±LIMITE.
export function spinta(valore: number, direzione: -1 | 1): number {
  return Math.max(-LIMITE, Math.min(LIMITE, valore + direzione * PASSO))
}

// Prima mezzanotte locale strettamente successiva a ts (robusta ai cambi d'ora).
export function prossimaMezzanotte(ts: number): number {
  const d = new Date(ts)
  d.setHours(24, 0, 0, 0)
  return d.getTime()
}

// Chiave 'YYYY-MM-DD' del giorno locale di ts.
export function chiaveGiorno(ts: number): string {
  const d = new Date(ts)
  const mese = String(d.getMonth() + 1).padStart(2, '0')
  const giorno = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mese}-${giorno}`
}

// Posizione CSS dell'ago sulla traccia: -LIMITE → 0%, 0 → 50%, +LIMITE → 100%.
// Input fuori scala (possibile dopo mutazioni future dei limiti) resta sulla traccia.
export function percento(valore: number): string {
  const v = Math.max(-LIMITE, Math.min(LIMITE, valore))
  return `${((v + LIMITE) / (2 * LIMITE)) * 100}%`
}
