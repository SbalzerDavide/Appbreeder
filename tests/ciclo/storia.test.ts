import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { Client } from '@libsql/client'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { makeTestDb } from '../kernel/helpers/testdb'
import { initSchema } from '@/lib/kernel/db'
import { estraiFinestra, scriviEstratto } from '@/lib/ciclo/estrai'
import { storiaRamo, MAX_DOCUMENTI, MAX_TESTO } from '@/lib/ciclo/storia'
import { SONDA } from '@/lib/ciclo/sonda'

let db: Client
let cleanup: () => void
let n = 0
beforeEach(async () => {
  ;({ client: db, cleanup } = await makeTestDb())
  await initSchema(db)
  for (const [id, nick, sex] of [['u1', 'u1', 'F'], ['u2', 'u2', 'F'], ['u3', 'u3', 'M'], ['s', SONDA, 'M']]) {
    await db.execute({
      sql: `INSERT INTO users (id, nickname, pin_hash, pin_salt, sex, age_band, education, profession, consent_at, created_at)
            VALUES (?, ?, 'h', 's', ?, '25-34', 'laurea', 'dev', 0, 0)`, args: [id, nick, sex],
    })
  }
  await db.execute(`INSERT INTO branches (id, status, current_generation, created_at) VALUES ('a', 'alive', 1, 0)`)
  await db.execute(`INSERT INTO cicli (da, a, esecutore, eseguito_a) VALUES (0, 1000, 'locale', 1001)`)
})
afterEach(() => cleanup())

const ev = (u: string, type: string, at: number, selector: string | null = null, gen = 0, meta: object | null = null, branch = 'a') => db.execute({
  sql: `INSERT INTO events (id, session_id, user_id, branch_id, generation, type, selector, meta, client_ts, seq, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
  args: [`e${n++}`, `s-${u}`, u, branch, gen, type, selector, meta ? JSON.stringify(meta) : null, at, at],
})
const doc = (id: string, coll: string, u: string, at: number, dati: object = { testo: 'ciao' }) => db.execute({
  sql: `INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a) VALUES ('a', ?, ?, ?, ?, ?)`,
  args: [coll, id, JSON.stringify(dati), u, at],
})
const leggi = () => storiaRamo(db, 'a', { da: 1000, a: 2000, segmenti: ['sex'] })

describe('storiaRamo', () => {
  it('conta ogni notte chiusa più quella in corso, senza sonda, altri rami né eventi dopo la finestra', async () => {
    await ev('u1', 'pageview', 500, null, 0); await ev('u2', 'pageview', 600, null, 0)
    await ev('u3', 'pageview', 1500, null, 1); await ev('s', 'pageview', 1500); await ev('u1', 'pageview', 1600, null, 1, null, 'b')
    await ev('u1', 'pageview', 2500, null, 1)
    await doc('d1', 'note', 'u1', 500); await doc('d2', 'note', 'u3', 1500); await doc('d3', 'note', 'u3', 2500)
    const s = await leggi()
    expect(s.nottiTotali).toBe(2)
    expect(s.notti).toMatchObject([
      { a: 1000, inCorso: false, generazione: 0, sessioni: 2, persone: 2, documenti: { note: 1 } },
      { a: 2000, inCorso: true, generazione: 1, sessioni: 1, persone: 1, documenti: { note: 1 } },
    ])
  })

  it('riassume persone e gruppi su tutta la storia, solo con le caratteristiche attive', async () => {
    await ev('u1', 'click', 500, '#x'); await ev('u1', 'click', 1500, '#x'); await ev('u2', 'click', 600, '#x'); await ev('u3', 'click', 700, '#y')
    await ev('u1', 'pageview', 500, null, 0, { sw: 390 })
    await doc('d1', 'note', 'u1', 500, { testo: '1234' }); await doc('d2', 'note', 'u2', 600, { testo: '12345678' })
    const s = await leggi()
    expect(s.persone.find((p) => p.utente === 'u1')).toMatchObject({ notti: 2, telefono: 1, desktop: 0, documenti: { note: 1 }, demografia: { sex: 'F' } })
    expect(s.gruppi.sex!.F).toEqual({
      persone: 2, notti: 2, click: { '#x': { n: 3, persone: 2 } }, documenti: { note: { n: 2, persone: 2, lunghezzaMedia: 6 } },
    })
    expect(s.gruppi.sex!.M).toMatchObject({ persone: 1, click: { '#y': { n: 1, persone: 1 } } })
    expect(Object.keys(s.gruppi)).toEqual(['sex'])
    expect(JSON.stringify(s)).not.toContain('laurea')
  })

  it('gli elementi dicono da quando e per quante notti sono usati', async () => {
    await ev('u1', 'click', 500, '#x'); await ev('u2', 'click', 1500, '#x', 1); await ev('u2', 'click', 1500, '#nuovo', 1)
    const s = await leggi()
    expect(s.elementi).toEqual([
      { selettore: '#x', n: 2, persone: 2, notti: 2, primaGenerazione: 0, ultimaGenerazione: 1, nStanotte: 1 },
      { selettore: '#nuovo', n: 1, persone: 1, notti: 1, primaGenerazione: 1, ultimaGenerazione: 1, nStanotte: 1 },
    ])
  })

  it('riporta i documenti con autore e notte, con un tetto al numero e alla lunghezza', async () => {
    await doc('sonda', 'note', 's', 100)
    for (let i = 0; i < MAX_DOCUMENTI + 5; i++) await doc(`d${i}`, 'note', 'u1', 200 + i, { testo: 'x'.repeat(MAX_TESTO + 50) })
    await doc('d1', 'risposte', 'u2', 1500, { testo: 'grazie' })
    const s = await leggi()
    const note = s.documenti.find((c) => c.collezione === 'note')!
    expect(note.totale).toBe(MAX_DOCUMENTI + 5)
    expect(note.elenco).toHaveLength(MAX_DOCUMENTI)
    expect(note.elenco.at(-1)!.id).toBe(`d${MAX_DOCUMENTI + 4}`)
    expect((note.elenco[0].dati as { testo: string }).testo).toBe('x'.repeat(MAX_TESTO) + '…')
    expect(s.documenti.find((c) => c.collezione === 'risposte')!.elenco).toMatchObject([{ id: 'd1', autore: 'u2', notte: 2 }])
  })

  it('estraiFinestra e scriviEstratto producono storia-<id>.json, e tolgono quelle vecchie', async () => {
    await ev('u1', 'click', 1500, '#x')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'storia-'))
    try {
      fs.writeFileSync(path.join(dir, 'storia-vecchio.json'), '{}')
      scriviEstratto(dir, await estraiFinestra(db, { da: 1000, a: 2000, segmenti: ['sex'] }))
      expect(fs.readdirSync(dir).sort()).toEqual(['estratto-a.json', 'riepilogo.json', 'storia-a.json'])
      expect(JSON.parse(fs.readFileSync(path.join(dir, 'storia-a.json'), 'utf8')).elementi).toHaveLength(1)
      expect(fs.readFileSync(path.join(dir, 'estratto-a.json'), 'utf8')).not.toContain('nottiTotali')
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })
})
