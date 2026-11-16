import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { Client } from '@libsql/client'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { makeTestDb } from '../kernel/helpers/testdb'
import { initSchema } from '@/lib/kernel/db'
import { getBranch } from '@/lib/kernel/branches'
import { riconcilia } from '@/lib/ciclo/riconcilia'

let db: Client
let cleanup: () => void
let tmp: string
const vecchi = { r: process.env.RAMI_DIR, l: process.env.LINEAGE_DIR }

const rami = (...p: string[]) => path.join(tmp, 'rami', ...p)
const lineage = (...p: string[]) => path.join(tmp, 'lineage', ...p)

function scrivi(file: string, testo: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, testo)
}

/** Ramo nel DB alla generazione `gen`, con le righe `generations` da `nato` a `gen`. */
async function ramo(id: string, gen: number, { padre = null as string | null, nato = 0, status = 'alive', creato = 1 } = {}) {
  await db.execute({
    sql: `INSERT INTO branches (id, status, parent_id, born_generation, current_generation, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    args: [id, status, padre, nato, gen, creato],
  })
  for (let n = padre ? nato + 1 : 0; n <= gen; n++) {
    await db.execute({
      sql: `INSERT INTO generations (branch_id, number, model, created_at) VALUES (?, ?, 'm', 1)`,
      args: [id, n],
    })
  }
}
const generazioni = async (id: string) =>
  (await db.execute({ sql: 'SELECT number FROM generations WHERE branch_id = ? ORDER BY number', args: [id] })).rows.map((r) => Number(r.number))

beforeEach(async () => {
  ;({ client: db, cleanup } = await makeTestDb())
  await initSchema(db)
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'riconcilia-'))
  process.env.RAMI_DIR = rami()
  process.env.LINEAGE_DIR = lineage()
  fs.mkdirSync(rami(), { recursive: true })
  fs.mkdirSync(lineage(), { recursive: true })
})
afterEach(() => {
  cleanup()
  fs.rmSync(tmp, { recursive: true, force: true })
  if (vecchi.r === undefined) delete process.env.RAMI_DIR; else process.env.RAMI_DIR = vecchi.r
  if (vecchi.l === undefined) delete process.env.LINEAGE_DIR; else process.env.LINEAGE_DIR = vecchi.l
})

describe('riconcilia', () => {
  it('DB e checkout allineati: nessuna azione', async () => {
    await ramo('rosso', 1)
    scrivi(lineage('rosso', 'gen-0', 'index.html'), 'g0')
    scrivi(lineage('rosso', 'gen-1', 'index.html'), 'g1')
    scrivi(rami('rosso', 'index.html'), 'g1')
    expect(await riconcilia(db)).toEqual([])
    expect((await getBranch(db, 'rosso'))?.current_generation).toBe(1)
    expect(await generazioni('rosso')).toEqual([0, 1])
  })

  it('push fallito: il DB torna alla generazione più alta presente nella lineage e rami/ si riallinea', async () => {
    await ramo('rosso', 3)
    scrivi(lineage('rosso', 'gen-0', 'index.html'), 'g0')
    scrivi(lineage('rosso', 'gen-1', 'index.html'), 'g1')
    // gen-2 e gen-3 sono rimaste nel checkout della notte fallita, non qui.
    scrivi(rami('rosso', 'index.html'), 'g3 mai pubblicata')
    const azioni = await riconcilia(db)
    expect(azioni).toEqual([{ ramo: 'rosso', azione: 'rollback', da: 3, a: 1 }])
    expect((await getBranch(db, 'rosso'))?.current_generation).toBe(1)
    expect(await generazioni('rosso')).toEqual([0, 1])
    expect(fs.readFileSync(rami('rosso', 'index.html'), 'utf8')).toBe('g1')
  })

  it('la gen 0 conta come presente se lineage/<id>/gen-0/index.html esiste', async () => {
    await ramo('rosso', 1)
    scrivi(lineage('rosso', 'gen-0', 'index.html'), 'g0')
    const azioni = await riconcilia(db)
    expect(azioni).toEqual([{ ramo: 'rosso', azione: 'rollback', da: 1, a: 0 }])
    expect((await getBranch(db, 'rosso'))?.current_generation).toBe(0)
    expect(await generazioni('rosso')).toEqual([0])
    expect(fs.readFileSync(rami('rosso', 'index.html'), 'utf8')).toBe('g0')
  })

  it('una cartella gen-N senza index.html non conta', async () => {
    await ramo('rosso', 2)
    scrivi(lineage('rosso', 'gen-0', 'index.html'), 'g0')
    scrivi(lineage('rosso', 'gen-2', 'changelog.md'), 'mezza')
    expect(await riconcilia(db)).toEqual([{ ramo: 'rosso', azione: 'rollback', da: 2, a: 0 }])
  })

  it('generazione presente ma file vivo diverso: lo riallinea alla lineage', async () => {
    await ramo('rosso', 1)
    scrivi(lineage('rosso', 'gen-1', 'index.html'), 'g1')
    scrivi(rami('rosso', 'index.html'), 'interrotto a metà')
    expect(await riconcilia(db)).toEqual([{ ramo: 'rosso', azione: 'riallineato', generazione: 1 }])
    expect(fs.readFileSync(rami('rosso', 'index.html'), 'utf8')).toBe('g1')
  })

  it('un figlio di fork vivo senza rami/<id>/index.html viene annullato', async () => {
    await ramo('rosso', 2)
    scrivi(lineage('rosso', 'gen-2', 'index.html'), 'g2')
    scrivi(rami('rosso', 'index.html'), 'g2')
    await ramo('blu', 3, { padre: 'rosso', nato: 2 })
    scrivi(lineage('blu', 'gen-3', 'index.html'), 'b3')
    await db.execute(`INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a) VALUES ('blu','c','1','{}','u',1)`)
    const azioni = await riconcilia(db)
    expect(azioni).toHaveLength(1)
    expect(azioni[0]).toMatchObject({ ramo: 'blu', azione: 'fork annullato' })
    expect(await getBranch(db, 'blu')).toBeNull()
    expect(await generazioni('blu')).toEqual([])
    expect(fs.existsSync(lineage('blu'))).toBe(false)
    expect((await getBranch(db, 'rosso'))?.current_generation).toBe(2)
  })

  it('un figlio di fork senza alcuna generazione nella lineage (fork non pubblicato) viene annullato', async () => {
    await ramo('rosso', 2)
    scrivi(lineage('rosso', 'gen-2', 'index.html'), 'g2')
    scrivi(rami('rosso', 'index.html'), 'g2')
    await ramo('blu', 3, { padre: 'rosso', nato: 2 })
    scrivi(rami('blu', 'index.html'), 'b3')
    scrivi(lineage('blu', 'ORIGINE.md'), 'origine')
    const azioni = await riconcilia(db)
    expect(azioni).toHaveLength(1)
    expect(azioni[0]).toMatchObject({ ramo: 'blu', azione: 'fork annullato' })
    expect(await getBranch(db, 'blu')).toBeNull()
    expect(fs.existsSync(rami('blu'))).toBe(false)
  })

  it('un figlio di fork con generazioni nella lineage fa rollback come gli altri', async () => {
    await ramo('rosso', 2)
    scrivi(lineage('rosso', 'gen-2', 'index.html'), 'g2')
    scrivi(rami('rosso', 'index.html'), 'g2')
    await ramo('blu', 4, { padre: 'rosso', nato: 2 })
    scrivi(lineage('blu', 'gen-3', 'index.html'), 'b3')
    scrivi(rami('blu', 'index.html'), 'b4')
    expect(await riconcilia(db)).toEqual([{ ramo: 'blu', azione: 'rollback', da: 4, a: 3 }])
    expect(await generazioni('blu')).toEqual([3])
    expect(fs.readFileSync(rami('blu', 'index.html'), 'utf8')).toBe('b3')
  })

  it('un ramo radice senza alcuna generazione nella lineage resta com\'è e viene segnalato', async () => {
    await ramo('rosso', 1)
    scrivi(rami('rosso', 'index.html'), 'g1')
    const azioni = await riconcilia(db)
    expect(azioni).toHaveLength(1)
    expect(azioni[0]).toMatchObject({ ramo: 'rosso', azione: 'non riconciliabile' })
    expect((await getBranch(db, 'rosso'))?.current_generation).toBe(1)
    expect(await generazioni('rosso')).toEqual([0, 1])
    expect(fs.readFileSync(rami('rosso', 'index.html'), 'utf8')).toBe('g1')
  })

  it('ignora i rami archiviati', async () => {
    await ramo('rosso', 0)
    scrivi(lineage('rosso', 'gen-0', 'index.html'), 'g0')
    scrivi(rami('rosso', 'index.html'), 'g0')
    await ramo('verde', 3, { status: 'archived' })
    expect(await riconcilia(db)).toEqual([])
    expect((await getBranch(db, 'verde'))?.current_generation).toBe(3)
  })

  it('un figlio nato prima dell\'ultima finestra chiusa non si annulla: segnalato, documenti intatti', async () => {
    await db.execute(`INSERT INTO cicli (da, a, esecutore, eseguito_a) VALUES (0, 1000, 'cloud', 1000)`)
    await ramo('rosso', 2)
    scrivi(lineage('rosso', 'gen-2', 'index.html'), 'g2')
    scrivi(rami('rosso', 'index.html'), 'g2')
    await ramo('blu', 3, { padre: 'rosso', nato: 2, creato: 500 })
    scrivi(lineage('blu', 'gen-3', 'index.html'), 'b3')
    await db.execute(`INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a) VALUES ('blu','c','1','{}','u',1)`)
    // rami/blu/index.html manca: senza la data sarebbe annullato.
    const azioni = await riconcilia(db)
    expect(azioni).toHaveLength(1)
    expect(azioni[0]).toMatchObject({ ramo: 'blu', azione: 'non riconciliabile' })
    expect((await getBranch(db, 'blu'))?.status).toBe('alive')
    expect(Number((await db.execute(`SELECT COUNT(*) AS n FROM documenti WHERE ramo = 'blu'`)).rows[0].n)).toBe(1)
    expect(fs.existsSync(lineage('blu', 'gen-3', 'index.html'))).toBe(true)
  })

  it('un figlio nato dopo l\'ultima finestra chiusa si annulla', async () => {
    await db.execute(`INSERT INTO cicli (da, a, esecutore, eseguito_a) VALUES (0, 1000, 'cloud', 1000)`)
    await ramo('rosso', 2)
    scrivi(lineage('rosso', 'gen-2', 'index.html'), 'g2')
    scrivi(rami('rosso', 'index.html'), 'g2')
    await ramo('blu', 3, { padre: 'rosso', nato: 2, creato: 1001 })
    const azioni = await riconcilia(db)
    expect(azioni[0]).toMatchObject({ ramo: 'blu', azione: 'fork annullato' })
    expect(await getBranch(db, 'blu')).toBeNull()
  })

  it('con rami vivi, rami/ o lineage/ mancanti: errore e nessuna modifica', async () => {
    await ramo('rosso', 1)
    await ramo('blu', 2, { padre: 'rosso', nato: 1, creato: 5 })
    for (const manca of [rami(), lineage()]) {
      fs.rmSync(manca, { recursive: true, force: true })
      await expect(riconcilia(db)).rejects.toThrow(/Cartella mancante/)
      expect((await getBranch(db, 'rosso'))?.current_generation).toBe(1)
      expect(await getBranch(db, 'blu')).not.toBeNull()
      fs.mkdirSync(manca, { recursive: true })
    }
  })

  it('DB dietro al checkout (lineage con una generazione oltre quella del DB): errore, nessuna cancellazione', async () => {
    // Scenario della review con il DB indietro: rosso è alla gen 1 nel DB ma il checkout ha già
    // la gen 2; blu, figlio nato dopo l'ultima finestra, non è nel checkout. Riparare vorrebbe
    // dire annullare blu e i suoi documenti: invece nessuna scrittura.
    await db.execute(`INSERT INTO cicli (da, a, esecutore, eseguito_a) VALUES (0, 1000, 'cloud', 1000)`)
    await ramo('rosso', 1)
    scrivi(lineage('rosso', 'gen-0', 'index.html'), 'g0')
    scrivi(lineage('rosso', 'gen-1', 'index.html'), 'g1')
    scrivi(lineage('rosso', 'gen-2', 'index.html'), 'g2')
    scrivi(rami('rosso', 'index.html'), 'g2')
    await ramo('blu', 2, { padre: 'rosso', nato: 1, creato: 1001 })
    await db.execute(`INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a) VALUES ('blu','c','1','{}','u',1)`)
    await expect(riconcilia(db)).rejects.toThrow(/DB dietro al checkout: rosso è alla generazione 1 nel DB ma esiste lineage\/rosso\/gen-2\/index\.html/)
    expect((await getBranch(db, 'rosso'))?.current_generation).toBe(1)
    expect(await generazioni('rosso')).toEqual([0, 1])
    expect((await getBranch(db, 'blu'))?.status).toBe('alive')
    expect(await generazioni('blu')).toEqual([2])
    expect(Number((await db.execute(`SELECT COUNT(*) AS n FROM documenti WHERE ramo = 'blu'`)).rows[0].n)).toBe(1)
    expect(fs.readFileSync(rami('rosso', 'index.html'), 'utf8')).toBe('g2')
  })

  it('DB dietro su un ramo e avanti su un altro: errore prima di qualunque rollback', async () => {
    await ramo('rosso', 3)
    scrivi(lineage('rosso', 'gen-1', 'index.html'), 'g1')
    scrivi(rami('rosso', 'index.html'), 'g3')
    await ramo('verde', 0)
    scrivi(lineage('verde', 'gen-0', 'index.html'), 'v0')
    scrivi(lineage('verde', 'gen-1', 'index.html'), 'v1')
    await expect(riconcilia(db)).rejects.toThrow(/DB dietro al checkout: verde/)
    expect((await getBranch(db, 'rosso'))?.current_generation).toBe(3)
    expect(await generazioni('rosso')).toEqual([0, 1, 2, 3])
    expect(fs.readFileSync(rami('rosso', 'index.html'), 'utf8')).toBe('g3')
  })

  it('una cartella gen-K oltre il DB ma senza index.html non conta come DB dietro', async () => {
    await ramo('rosso', 1)
    scrivi(lineage('rosso', 'gen-1', 'index.html'), 'g1')
    scrivi(lineage('rosso', 'gen-2', 'changelog.md'), 'mezza')
    scrivi(rami('rosso', 'index.html'), 'g1')
    expect(await riconcilia(db)).toEqual([])
  })

  it('senza rami vivi non controlla le cartelle', async () => {
    fs.rmSync(rami(), { recursive: true, force: true })
    fs.rmSync(lineage(), { recursive: true, force: true })
    expect(await riconcilia(db)).toEqual([])
  })
})
