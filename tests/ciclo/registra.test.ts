import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { Client } from '@libsql/client'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { makeTestDb } from '../kernel/helpers/testdb'
import { initSchema } from '@/lib/kernel/db'
import { getBranch } from '@/lib/kernel/branches'
import { registraGenerazione } from '@/lib/ciclo/registra'

let db: Client
let cleanup: () => void
let tmp: string
const vecchi = { r: process.env.RAMI_DIR, l: process.env.LINEAGE_DIR }

beforeEach(async () => {
  ;({ client: db, cleanup } = await makeTestDb())
  await initSchema(db)
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'registra-'))
  process.env.RAMI_DIR = path.join(tmp, 'rami')
  process.env.LINEAGE_DIR = path.join(tmp, 'lineage')
  await db.execute({
    sql: `INSERT INTO branches (id, status, current_generation, created_at) VALUES ('rosso', 'alive', 0, 0)`,
    args: [],
  })
  await db.execute({
    sql: `INSERT INTO generations (branch_id, number, model, changelog, created_at) VALUES ('rosso', 0, 'seed', 'seme', 0)`,
    args: [],
  })
})
afterEach(() => {
  cleanup()
  fs.rmSync(tmp, { recursive: true, force: true })
  if (vecchi.r === undefined) delete process.env.RAMI_DIR; else process.env.RAMI_DIR = vecchi.r
  if (vecchi.l === undefined) delete process.env.LINEAGE_DIR; else process.env.LINEAGE_DIR = vecchi.l
})

function screenshot(): string {
  const p = path.join(tmp, 'shot.png')
  fs.writeFileSync(p, Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]))
  return p
}

describe('registraGenerazione', () => {
  it('registra la generazione N+1: riga, current_generation e file di lineage', async () => {
    const n = await registraGenerazione(db, {
      id: 'rosso',
      html: '<!doctype html><p>nuovo</p>',
      changelog: 'Bottone più grande.',
      digest: '# Digest\nla gente clicca',
      modello: 'claude-opus',
      screenshot: screenshot(),
    })
    expect(n).toBe(1)
    expect((await getBranch(db, 'rosso'))?.current_generation).toBe(1)

    const righe = (await db.execute(`SELECT * FROM generations WHERE branch_id = 'rosso' AND number = 1`)).rows
    expect(righe).toHaveLength(1)
    expect(righe[0].model).toBe('claude-opus')
    expect(righe[0].status).toBe('alive')
    expect(String(righe[0].changelog)).toContain('Bottone più grande.')
    expect(righe[0].screenshot_path).toBe(path.join('rosso', 'gen-1', 'screenshot.png'))

    const dir = path.join(tmp, 'lineage', 'rosso', 'gen-1')
    expect(fs.readFileSync(path.join(dir, 'index.html'), 'utf8')).toBe('<!doctype html><p>nuovo</p>')
    expect(fs.readFileSync(path.join(dir, 'digest.md'), 'utf8')).toContain('la gente clicca')
    expect(fs.readFileSync(path.join(dir, 'changelog.md'), 'utf8').trimEnd()).toMatch(/\nmodello claude-opus$/)
    expect(fs.readFileSync(path.join(dir, 'changelog.md'), 'utf8')).toContain('Bottone più grande.')
    expect(fs.readFileSync(path.join(dir, 'screenshot.png'))).toEqual(fs.readFileSync(path.join(tmp, 'shot.png')))
  })

  it('se il DB rifiuta la scrittura non lascia la cartella della generazione', async () => {
    // Una riga già presente per la gen 1 fa fallire l'INSERT sul vincolo UNIQUE.
    await db.execute(`INSERT INTO generations (branch_id, number, model, created_at) VALUES ('rosso', 1, 'x', 0)`)
    await expect(
      registraGenerazione(db, {
        id: 'rosso', html: 'x', changelog: 'c', digest: 'd', modello: 'm', screenshot: screenshot(),
      })
    ).rejects.toThrow()
    expect(fs.existsSync(path.join(tmp, 'lineage', 'rosso', 'gen-1'))).toBe(false)
    expect((await getBranch(db, 'rosso'))?.current_generation).toBe(0)
  })

  it('changelog.md e digest.md aprono con quando (e giorno, se passato)', async () => {
    const quando = new Date('2026-11-16T10:20:30.123Z')
    await registraGenerazione(db, {
      id: 'rosso', html: 'x', changelog: 'c', digest: 'd', modello: 'm', screenshot: screenshot(), quando, giorno: 4,
    })
    const dir = path.join(tmp, 'lineage', 'rosso', 'gen-1')
    expect(fs.readFileSync(path.join(dir, 'changelog.md'), 'utf8')).toBe('quando: 2026-11-16T10:20:30.123Z\ngiorno: 4\n\nc\n\nmodello m\n')
    expect(fs.readFileSync(path.join(dir, 'digest.md'), 'utf8')).toBe('quando: 2026-11-16T10:20:30.123Z\ngiorno: 4\n\nd\n')
    // Nel DB il changelog resta senza intestazione.
    const r = (await db.execute(`SELECT changelog FROM generations WHERE branch_id = 'rosso' AND number = 1`)).rows[0]
    expect(r.changelog).toBe('c')
  })

  it('una cartella gen-N+1 orfana (nessuna riga nel DB) viene rimossa e la registrazione prosegue', async () => {
    const orfana = path.join(tmp, 'lineage', 'rosso', 'gen-1')
    fs.mkdirSync(orfana, { recursive: true })
    fs.writeFileSync(path.join(orfana, 'index.html'), 'resto di un processo ucciso')
    fs.writeFileSync(path.join(orfana, 'avanzo.txt'), 'x')
    const n = await registraGenerazione(db, {
      id: 'rosso', html: 'nuovo', changelog: 'c', digest: 'd', modello: 'm', screenshot: screenshot(),
    })
    expect(n).toBe(1)
    expect(fs.readFileSync(path.join(orfana, 'index.html'), 'utf8')).toBe('nuovo')
    expect(fs.existsSync(path.join(orfana, 'avanzo.txt'))).toBe(false)
    expect((await getBranch(db, 'rosso'))?.current_generation).toBe(1)
  })

  it('una cartella gen-N+1 con la sua riga nel DB non viene toccata', async () => {
    const dir = path.join(tmp, 'lineage', 'rosso', 'gen-1')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'index.html'), 'registrata')
    await db.execute(`INSERT INTO generations (branch_id, number, model, created_at) VALUES ('rosso', 1, 'x', 0)`)
    await expect(
      registraGenerazione(db, { id: 'rosso', html: 'x', changelog: 'c', digest: 'd', modello: 'm', screenshot: screenshot() })
    ).rejects.toThrow(/già registrata/)
    expect(fs.readFileSync(path.join(dir, 'index.html'), 'utf8')).toBe('registrata')
  })

  it('rifiuta un ramo inesistente', async () => {
    await expect(
      registraGenerazione(db, {
        id: 'blu', html: 'x', changelog: 'c', digest: 'd', modello: 'm', screenshot: screenshot(),
      })
    ).rejects.toThrow(/blu/)
  })
})
