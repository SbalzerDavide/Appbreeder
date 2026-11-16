import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { Client } from '@libsql/client'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { makeTestDb } from '../kernel/helpers/testdb'
import { initSchema } from '@/lib/kernel/db'
import { creaRamo } from '@/lib/kernel/branches'
import { archivia, inattivi } from '@/lib/ciclo/archivia'

let db: Client
let cleanup: () => void
let tmp: string
const vecchio = process.env.LINEAGE_DIR
const GIORNO = 86_400_000
const ORA = 1_800_000_000_000

beforeEach(async () => {
  ;({ client: db, cleanup } = await makeTestDb())
  await initSchema(db)
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'archivia-'))
  process.env.LINEAGE_DIR = path.join(tmp, 'lineage')
  for (const [id, nick] of [['u1', 'vero'], ['u2', 'hc_probe']]) {
    await db.execute({
      sql: `INSERT INTO users (id, nickname, pin_hash, pin_salt, sex, age_band, education, profession, consent_at, created_at)
            VALUES (?, ?, 'h', 's', 'x', 'x', 'x', 'x', 1, 1)`,
      args: [id, nick],
    })
  }
})
afterEach(() => {
  cleanup()
  fs.rmSync(tmp, { recursive: true, force: true })
  if (vecchio === undefined) delete process.env.LINEAGE_DIR; else process.env.LINEAGE_DIR = vecchio
})

async function ramo(id: string, nato: number) {
  await creaRamo(db, { id, parentId: null, generazione: 0 })
  await db.execute({ sql: 'UPDATE branches SET created_at = ? WHERE id = ?', args: [nato, id] })
}
async function evento(branch: string, user: string, quando: number, id = Math.random().toString(36)) {
  await db.execute({
    sql: `INSERT INTO events (id, session_id, user_id, branch_id, type, created_at) VALUES (?, 's', ?, ?, 'click', ?)`,
    args: [id, user, branch, quando],
  })
}

describe('archivia', () => {
  it('aggiorna lo stato e scrive ARCHIVIATO.md', async () => {
    await ramo('rosso', 0)
    await ramo('blu', 0)
    await archivia(db, 'rosso', 'Nessun interesse.')
    const r = (await db.execute(`SELECT status, archived_at FROM branches WHERE id = 'rosso'`)).rows[0]
    expect(r.status).toBe('archived')
    expect(Number(r.archived_at)).toBeGreaterThan(0)
    expect(fs.readFileSync(path.join(tmp, 'lineage', 'rosso', 'ARCHIVIATO.md'), 'utf8')).toContain('Nessun interesse.')
  })

  it('rifiuta un ramo inesistente', async () => {
    await ramo('rosso', 0)
    await expect(archivia(db, 'nope', 'x')).rejects.toThrow(/non esiste o non è vivo/)
  })

  it('non archivia mai l\'ultimo ramo vivo', async () => {
    await ramo('rosso', 0)
    await ramo('blu', 0)
    await archivia(db, 'rosso', 'fermo')
    await expect(archivia(db, 'blu', 'fermo anche lui')).rejects.toThrow(/ultimo ramo vivo/)
    const r = (await db.execute(`SELECT status FROM branches WHERE id = 'blu'`)).rows[0]
    expect(r.status).toBe('alive')
    expect(fs.existsSync(path.join(tmp, 'lineage', 'blu', 'ARCHIVIATO.md'))).toBe(false)
  })
})

describe('inattivi', () => {
  it('restituisce solo i rami senza eventi recenti, ignorando hc_probe', async () => {
    const vecchio = ORA - 30 * GIORNO
    for (const id of ['attivo', 'solosonda', 'muto', 'vecchioevento', 'nuovo']) await ramo(id, id === 'nuovo' ? ORA - 2 * GIORNO : vecchio)
    await evento('attivo', 'u1', ORA - GIORNO)
    await evento('solosonda', 'u2', ORA - GIORNO)
    await evento('vecchioevento', 'u1', ORA - 10 * GIORNO)
    await ramo('archiviato', vecchio)
    await db.execute(`UPDATE branches SET status = 'archived' WHERE id = 'archiviato'`)
    const ids = await inattivi(db, { giorni: 7, ora: ORA })
    expect(ids.sort()).toEqual(['muto', 'solosonda', 'vecchioevento'])
  })

  it('se tutti i rami vivi sono inattivi ne lascia fuori uno: quello con l\'ultimo evento più recente', async () => {
    const vecchio = ORA - 30 * GIORNO
    for (const id of ['a', 'b', 'c']) await ramo(id, vecchio)
    await evento('a', 'u1', ORA - 20 * GIORNO)
    await evento('b', 'u1', ORA - 10 * GIORNO)
    await evento('c', 'u2', ORA - GIORNO) // solo la sonda: non conta
    expect((await inattivi(db, { giorni: 7, ora: ORA })).sort()).toEqual(['a', 'c'])
  })

  it('senza eventi resta fuori il ramo più giovane; l\'unico ramo vivo non è mai inattivo', async () => {
    await ramo('vecchio', ORA - 30 * GIORNO)
    expect(await inattivi(db, { giorni: 7, ora: ORA })).toEqual([])
    await ramo('giovane', ORA - 20 * GIORNO)
    expect(await inattivi(db, { giorni: 7, ora: ORA })).toEqual(['vecchio'])
  })
})
