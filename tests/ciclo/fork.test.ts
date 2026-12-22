import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { Client } from '@libsql/client'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { makeTestDb } from '../kernel/helpers/testdb'
import { initSchema } from '@/lib/kernel/db'
import { creaRamo, getBranch } from '@/lib/kernel/branches'
import { forka, annullaFork } from '@/lib/ciclo/fork'
import type { applicaProposta } from '@/lib/ciclo/applica'

let db: Client
let cleanup: () => void
let tmp: string
const vecchi = { r: process.env.RAMI_DIR, l: process.env.LINEAGE_DIR }

const rami = (...p: string[]) => path.join(tmp, 'rami', ...p)
const lineage = (...p: string[]) => path.join(tmp, 'lineage', ...p)

async function nuovoRamo(id: string, gen = 2) {
  await creaRamo(db, { id, parentId: null, generazione: gen })
  fs.mkdirSync(rami(id), { recursive: true })
  fs.writeFileSync(rami(id, 'index.html'), `<html>${id}</html>`)
}
async function conteggio(sql: string, ...args: string[]): Promise<number> {
  return Number((await db.execute({ sql, args })).rows[0].n)
}

const applicaOk: typeof applicaProposta = async () => ({ applicata: true, generazione: 3 })
const applicaKo: typeof applicaProposta = async () => ({ applicata: false, motivo: 'no', causa: 'proposta' })

function opz(applica: typeof applicaProposta, extra = {}) {
  return {
    padre: 'rosso', figlioHtml: '<html>figlio</html>', changelog: 'c', digest: 'd',
    motivazione: 'Perché sì.', segmento: 'sex: F', modello: 'm', base: 'http://x', invito: 'i', pin: '1', applica, ...extra,
  }
}

beforeEach(async () => {
  ;({ client: db, cleanup } = await makeTestDb())
  await initSchema(db)
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fork-'))
  process.env.RAMI_DIR = rami()
  process.env.LINEAGE_DIR = lineage()
  await nuovoRamo('rosso')
  for (const id of ['a', 'b', 'c']) {
    await db.execute({
      sql: `INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a) VALUES ('rosso','col',?,'{}','u',1)`,
      args: [id],
    })
  }
})
afterEach(() => {
  cleanup()
  fs.rmSync(tmp, { recursive: true, force: true })
  if (vecchi.r === undefined) delete process.env.RAMI_DIR; else process.env.RAMI_DIR = vecchi.r
  if (vecchi.l === undefined) delete process.env.LINEAGE_DIR; else process.env.LINEAGE_DIR = vecchi.l
})

describe('forka', () => {
  it('crea il figlio con documenti, pagina e ORIGINE.md, e muta il figlio', async () => {
    const applica = vi.fn(async (_db, o) => {
      // al momento dell'applica il figlio esiste già
      expect(o.id).toBe('blu')
      expect(fs.existsSync(rami('blu', 'index.html'))).toBe(true)
      return { applicata: true as const, generazione: 3 }
    })
    const esito = await forka(db, opz(applica as unknown as typeof applicaProposta, { segmento: 'age_band 55-64', giorno: 9 }))
    expect(esito).toEqual({ nato: true, figlio: 'blu', generazione: 3 })
    expect(applica.mock.calls[0][1]).toMatchObject({ propostaHtml: '<html>figlio</html>', changelog: 'c', digest: 'd' })
    const figlio = await getBranch(db, 'blu')
    expect(figlio?.status).toBe('alive')
    expect(figlio?.parent_id).toBe('rosso')
    expect(await conteggio(`SELECT COUNT(*) AS n FROM documenti WHERE ramo = ?`, 'blu')).toBe(3)
    expect(await conteggio(`SELECT COUNT(*) AS n FROM documenti WHERE ramo = ?`, 'rosso')).toBe(3)
    const origine = fs.readFileSync(lineage('blu', 'ORIGINE.md'), 'utf8')
    expect(origine).toContain('rosso')
    expect(origine).toContain('Perché sì.')
    expect(origine).toContain('- generazione del padre: 2')
    expect(origine).toContain('- segmento: age_band 55-64')
    expect(origine).toContain('- giorno: 9')
    expect(fs.existsSync(lineage('rosso', 'fork-annullati'))).toBe(false)
  })

  it('il figlio ha index.html = figlioHtml quando applica installa la proposta', async () => {
    const applica: typeof applicaProposta = async (_db, o) => {
      fs.writeFileSync(rami(o.id, 'index.html'), o.propostaHtml)
      return { applicata: true, generazione: 3 }
    }
    await forka(db, opz(applica))
    expect(fs.readFileSync(rami('blu', 'index.html'), 'utf8')).toBe('<html>figlio</html>')
    expect(fs.readFileSync(rami('rosso', 'index.html'), 'utf8')).toBe('<html>rosso</html>')
  })

  it('con 4 rami vivi rifiuta senza lasciare tracce', async () => {
    for (const id of ['x1', 'x2', 'x3']) await nuovoRamo(id)
    const applica = vi.fn(applicaOk)
    const esito = await forka(db, opz(applica))
    expect(esito.nato).toBe(false)
    expect((esito as { causa?: string }).causa).toBeUndefined()
    expect(applica).not.toHaveBeenCalled()
    expect(await conteggio(`SELECT COUNT(*) AS n FROM branches`)).toBe(4)
    expect(fs.existsSync(rami('blu'))).toBe(false)
    expect(fs.existsSync(lineage('blu'))).toBe(false)
  })

  describe('segmento e caratteristiche attive', () => {
    async function rifiutoSenzaTracce(extra: object, motivo: RegExp) {
      const applica = vi.fn(applicaOk)
      const esito = await forka(db, opz(applica, extra))
      expect(esito.nato).toBe(false)
      expect(!esito.nato && esito.motivo).toMatch(motivo)
      expect((esito as { causa?: string }).causa).toBeUndefined()
      expect(applica).not.toHaveBeenCalled()
      expect(await conteggio(`SELECT COUNT(*) AS n FROM branches`)).toBe(1)
      expect(fs.existsSync(rami('blu'))).toBe(false)
      expect(fs.existsSync(lineage('blu'))).toBe(false)
      expect(fs.existsSync(lineage('rosso', 'fork-annullati'))).toBe(false)
    }

    it('fork spento: rifiuta senza lasciare tracce', async () => {
      await rifiutoSenzaTracce({ segmenti: [] }, /spento/)
    })

    it('segmento su una caratteristica spenta: rifiuta senza lasciare tracce', async () => {
      await rifiutoSenzaTracce({ segmenti: ['sex'], segmento: 'age_band: 55-64, 65+' }, /age_band/)
    })

    it('segmento che non nomina una caratteristica, o mancante: rifiuta', async () => {
      await rifiutoSenzaTracce({ segmenti: ['sex'], segmento: 'le donne' }, /sex/)
      await rifiutoSenzaTracce({ segmenti: ['sex'], segmento: undefined }, /sex/)
    })

    it('segmento su una caratteristica attiva: il fork nasce', async () => {
      const esito = await forka(db, opz(applicaOk, { segmenti: ['sex'], segmento: 'sex: F' }))
      expect(esito).toMatchObject({ nato: true, figlio: 'blu' })
    })

    it('senza `segmenti` legge CICLO_SEGMENTI_FORK', async () => {
      const prima = process.env.CICLO_SEGMENTI_FORK
      process.env.CICLO_SEGMENTI_FORK = 'education'
      try {
        await rifiutoSenzaTracce({ segmento: 'sex: F' }, /sex/)
      } finally {
        if (prima === undefined) delete process.env.CICLO_SEGMENTI_FORK; else process.env.CICLO_SEGMENTI_FORK = prima
      }
    })
  })

  it('se la mutazione fallisce annulla il fork e riporta la causa', async () => {
    const before = await getBranch(db, 'rosso')
    const esito = await forka(db, opz(applicaKo))
    expect(esito).toMatchObject({ nato: false, causa: 'proposta' })
    expect(esito.nato === false && esito.motivo).toContain('no')
    expect(await getBranch(db, 'blu')).toBeNull()
    expect(await conteggio(`SELECT COUNT(*) AS n FROM documenti WHERE ramo = ?`, 'blu')).toBe(0)
    expect(await conteggio(`SELECT COUNT(*) AS n FROM generations WHERE branch_id = ?`, 'blu')).toBe(0)
    expect(fs.existsSync(rami('blu'))).toBe(false)
    expect(fs.existsSync(lineage('blu'))).toBe(false)
    expect(await getBranch(db, 'rosso')).toEqual(before)
    expect(await conteggio(`SELECT COUNT(*) AS n FROM documenti WHERE ramo = ?`, 'rosso')).toBe(3)
    expect(fs.readFileSync(rami('rosso', 'index.html'), 'utf8')).toBe('<html>rosso</html>')
  })

  it('un fork annullato lascia al padre fork-annullati/<quando>.md con motivazione, segmento, motivo e changelog', async () => {
    const esito = await forka(db, opz(applicaKo, { segmento: 'profession creativo/design', changelog: 'Tela più grande.', giorno: 5 }))
    expect(esito.nato).toBe(false)
    const dir = lineage('rosso', 'fork-annullati')
    const file = fs.readdirSync(dir)
    expect(file).toHaveLength(1)
    expect(file[0]).toMatch(/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z\.md$/)
    const testo = fs.readFileSync(path.join(dir, file[0]), 'utf8')
    for (const atteso of ['Perché sì.', 'profession creativo/design', 'Mutazione del figlio rifiutata: no', 'Tela più grande.', '- giorno: 5'])
      expect(testo).toContain(atteso)
  })

  it('un\'eccezione di applica annulla il fork (causa infrastruttura)', async () => {
    const esito = await forka(db, opz(async () => { throw new Error('boom') }))
    expect(esito).toMatchObject({ nato: false, causa: 'infrastruttura' })
    expect(await getBranch(db, 'blu')).toBeNull()
    expect(fs.readdirSync(lineage('rosso', 'fork-annullati'))).toHaveLength(1)
  })

  it('passa gestisciSegnali e giorno ad applica', async () => {
    const applica = vi.fn(applicaOk)
    await forka(db, opz(applica, { gestisciSegnali: true, giorno: 2 }))
    expect(applica.mock.calls[0][1]).toMatchObject({ gestisciSegnali: true, giorno: 2 })
  })

  it('un fork annullato non consuma l\'id', async () => {
    await forka(db, opz(applicaKo))
    const esito = await forka(db, opz(applicaOk))
    expect(esito).toMatchObject({ nato: true, figlio: 'blu' })
  })

  it('rifiuta un padre inesistente o non vivo', async () => {
    expect((await forka(db, opz(applicaOk, { padre: 'nope' }))).nato).toBe(false)
    await db.execute(`UPDATE branches SET status = 'archived' WHERE id = 'rosso'`)
    expect((await forka(db, opz(applicaOk))).nato).toBe(false)
  })
})

describe('annullaFork', () => {
  it('toglie prima la riga branches, poi i file', async () => {
    await nuovoRamo('blu')
    const ordine: string[] = []
    const execute = db.execute.bind(db)
    const spia = vi.spyOn(db, 'execute').mockImplementation(((q: Parameters<Client['execute']>[0]) => {
      const sql = typeof q === 'string' ? q : q.sql
      ordine.push(`${sql.split(' WHERE')[0]} (file: ${fs.existsSync(rami('blu')) ? 'ci sono' : 'già tolti'})`)
      return execute(q)
    }) as Client['execute'])
    try {
      await annullaFork(db, 'blu')
    } finally {
      spia.mockRestore()
    }
    expect(ordine[0]).toBe('DELETE FROM branches (file: ci sono)')
    expect(ordine.every((o) => o.endsWith('(file: ci sono)'))).toBe(true)
    expect(fs.existsSync(rami('blu'))).toBe(false)
    expect(await getBranch(db, 'blu')).toBeNull()
  })

  it('è idempotente su un figlio inesistente', async () => {
    await annullaFork(db, 'blu')
    expect(await getBranch(db, 'rosso')).not.toBeNull()
  })
})
