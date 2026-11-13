import fs from 'node:fs'
import path from 'node:path'
import { dirLineage, idValido } from './percorsi'

/**
 * Screenshot della generazione `generazione` del ramo, o della piu alta
 * generazione precedente che ne ha uno; `null` se nessuna.
 */
export function percorsoAnteprima(id: string, generazione: number): string | null {
  if (!idValido(id)) return null
  const base = path.join(dirLineage(), id)
  let nomi: string[]
  try {
    nomi = fs.readdirSync(base)
  } catch {
    return null
  }
  const gens = nomi
    .map((n) => /^gen-(\d+)$/.exec(n))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => Number(m[1]))
    .filter((g) => g <= generazione)
    .sort((a, b) => b - a)
  for (const g of gens) {
    const p = path.join(base, `gen-${g}`, 'screenshot.png')
    if (fs.existsSync(p)) return p
  }
  return null
}
