import fs from 'node:fs'
import path from 'node:path'

/**
 * Memoria notturna della lineage: i file che le notti successive leggono per non ripetere gli
 * errori (proposte scartate, notti non valutate, fork annullati). Un file per notte, mai
 * sovrascritto, con il momento nel nome.
 */

/** Momento ISO adatto a un nome di file (niente `:` né `.`): `2026-11-16T10-20-30-123Z`. */
export function marcaTempo(d: Date): string {
  return d.toISOString().replace(/[:.]/g, '-')
}

/** Righe d'intestazione comuni: `- quando: <ISO>` e, se noto, `- giorno: <N>`. */
export function intestazione(quando: Date, giorno?: number): string[] {
  const righe = [`- quando: ${quando.toISOString()}`]
  if (giorno !== undefined) righe.push(`- giorno: ${giorno}`)
  return righe
}

/**
 * Scrive `<dir>/<nome>.md` senza mai sovrascrivere: se il file esiste già (due note nello stesso
 * millisecondo) aggiunge `-2`, `-3`... Restituisce il percorso scritto.
 */
export function scriviNota(dir: string, nome: string, testo: string): string {
  fs.mkdirSync(dir, { recursive: true })
  let file = path.join(dir, `${nome}.md`)
  for (let i = 2; fs.existsSync(file); i++) file = path.join(dir, `${nome}-${i}.md`)
  fs.writeFileSync(file, testo.endsWith('\n') ? testo : testo + '\n')
  return file
}
