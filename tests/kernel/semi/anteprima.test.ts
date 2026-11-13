import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { percorsoAnteprima } from '@/lib/kernel/semi/anteprima'

let tmp: string
const vecchio = process.env.LINEAGE_DIR

function shot(id: string, g: number) {
  const d = path.join(tmp, id, `gen-${g}`)
  fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(d, 'screenshot.png'), 'x')
  return path.join(d, 'screenshot.png')
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'antep-'))
  process.env.LINEAGE_DIR = tmp
})
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true })
  if (vecchio === undefined) delete process.env.LINEAGE_DIR
  else process.env.LINEAGE_DIR = vecchio
})

describe('percorsoAnteprima', () => {
  it('screenshot della generazione richiesta', () => {
    shot('blu', 1)
    const p2 = shot('blu', 2)
    expect(percorsoAnteprima('blu', 2)).toBe(p2)
  })
  it('ricade sulla generazione piu alta precedente', () => {
    const p1 = shot('blu', 1)
    fs.mkdirSync(path.join(tmp, 'blu', 'gen-3'), { recursive: true })
    expect(percorsoAnteprima('blu', 3)).toBe(p1)
  })
  it('ignora generazioni successive', () => {
    shot('blu', 5)
    expect(percorsoAnteprima('blu', 3)).toBeNull()
  })
  it('null se non esiste nulla', () => {
    expect(percorsoAnteprima('blu', 3)).toBeNull()
  })
  it('null per id non valido', () => {
    expect(percorsoAnteprima('../x', 0)).toBeNull()
  })
})
