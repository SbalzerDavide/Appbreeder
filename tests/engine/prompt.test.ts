import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

// I prompt dell'engine valgono per qualunque seme: non nominano mai un seme, un colore,
// un gene o un id di ramo concreto (spec §7.1).

const radice = path.resolve(__dirname, '..', '..')
const file = {
  costituzione: path.join(radice, 'engine', 'COSTITUZIONE.md'),
  digest: path.join(radice, 'engine', 'prompt', 'digest.md'),
  esegui: path.join(radice, 'engine', 'prompt', 'esegui.md'),
}
const vietate = ['muro', 'tela', 'fune', 'mattonell', 'rosso', 'viola', 'seed-', 'NON e disponibile']

function leggi(p: string): string {
  return fs.readFileSync(p, 'utf8')
}

describe('prompt dell\'engine', () => {
  it.each(Object.entries(file))('%s esiste e non è vuoto', (_nome, p) => {
    expect(fs.existsSync(p)).toBe(true)
    expect(leggi(p).trim().length).toBeGreaterThan(0)
  })

  it('digest.md dichiara le variabili attese', () => {
    const testo = leggi(file.digest)
    expect(testo).toContain('Variabili:')
    for (const v of ['PROGETTO', 'ESTRATTO_DIR', 'LAVORO_DIR', 'GIORNO']) expect(testo).toContain(v)
  })

  it.each(Object.entries(file))('%s non nomina semi o rami concreti', (_nome, p) => {
    const testo = leggi(p).toLowerCase()
    for (const parola of vietate) expect(testo, `contiene «${parola}»`).not.toContain(parola.toLowerCase())
  })
})
