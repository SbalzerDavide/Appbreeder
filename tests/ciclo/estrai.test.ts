import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { Client } from '@libsql/client'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { makeTestDb } from '../kernel/helpers/testdb'
import { initSchema } from '@/lib/kernel/db'
import { estraiFinestra, scriviEstratto } from '@/lib/ciclo/estrai'
import { ultimaFinestra, chiudiFinestra } from '@/lib/ciclo/finestra'

let db: Client
let cleanup: () => void
beforeEach(async () => {
  ;({ client: db, cleanup } = await makeTestDb())
  await initSchema(db)
})
afterEach(() => cleanup())

const DA = 1000
const A = 100000
let n = 0

async function utente(id: string, nickname = id) {
  await db.execute({
    sql: `INSERT INTO users (id, nickname, pin_hash, pin_salt, sex, age_band, education, profession, consent_at, created_at)
          VALUES (?, ?, 'h', 's', 'F', '25-34', 'laurea', 'dev', 0, 0)`,
    args: [id, nickname],
  })
}
async function ramo(id: string, gen = 0, status = 'alive') {
  await db.execute({
    sql: 'INSERT INTO branches (id, status, current_generation, created_at) VALUES (?, ?, ?, 0)',
    args: [id, status, gen],
  })
}
type Ev = {
  s: string; u: string; b?: string | null; type?: string; selector?: string; text?: string
  path?: string; meta?: unknown; cts?: number | null; seq?: number; at?: number
}
async function ev(e: Ev) {
  const at = e.at ?? 5000
  await db.execute({
    sql: `INSERT INTO events (id, session_id, user_id, branch_id, generation, type, selector, text, path, meta, client_ts, seq, created_at)
          VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      `e${n++}`, e.s, e.u, e.b === undefined ? 'a' : e.b, e.type ?? 'click', e.selector ?? null, e.text ?? null,
      e.path ?? null, e.meta ? JSON.stringify(e.meta) : null, e.cts === undefined ? at : e.cts, e.seq ?? null, at,
    ],
  })
}
const pv = (s: string, u: string, b: string | null, at: number) =>
  ev({ s, u, b, type: 'pageview', path: b ? `/b/${b}` : '/lobby', at })

describe('estraiFinestra', () => {
  it('l\'uso del ramo è nell\'estratto: visita sul telefono e trascinamenti', async () => {
    await utente('u1'); await utente('u2'); await ramo('a')
    await ev({ s: 's1', u: 'u1', type: 'pageview', path: '/b/a', meta: { v: 'a1', sw: 390, w: 390, h: 844, touch: true }, at: 2000, seq: 0 })
    await ev({ s: 's1', u: 'u1', type: 'drag', selector: '.g', meta: { v: 'a1', x2: 40, y2: 10 }, at: 2100, seq: 1 })
    const { rami } = await estraiFinestra(db, { da: DA, a: A })
    const r = rami.find((x) => x.id === 'a')!
    expect(r.visite[0]).toMatchObject({ visita: 'a1', dispositivo: 'telefono', prime: ['drag .g'] })
    expect(r.trascinamenti.totale).toBe(1)
    expect(r.dispositivi).toMatchObject({ [Object.keys(r.dispositivi)[0]]: { telefono: 1, desktop: 0, schermi: ['390x844'] } })
  })

  it('soglia: 3 sessioni da 2 utenti sì, da 1 utente no; fuori finestra e hc_probe ignorati', async () => {
    await utente('u1'); await utente('u2'); await utente('hc', 'hc_probe')
    await ramo('a'); await ramo('b'); await ramo('morto', 0, 'archived')
    await pv('s1', 'u1', 'a', 2000); await pv('s2', 'u2', 'a', 2000); await pv('s3', 'u1', 'a', 2000)
    for (const s of ['x1', 'x2', 'x3']) await pv(s, 'u1', 'b', 2000)
    await pv('old', 'u2', 'b', 500)
    await pv('hp1', 'hc', 'b', 2000); await pv('hp2', 'hc', 'b', 2000)
    const r = await estraiFinestra(db, { da: DA, a: A })
    expect(r.rami.map((x) => x.id)).toEqual(['a', 'b'])
    const a = r.rami[0], b = r.rami[1]
    expect([a.sessioni, a.utenti, a.sopraSoglia]).toEqual([3, 2, true])
    expect([b.sessioni, b.utenti, b.sopraSoglia]).toEqual([3, 1, false])
    expect(b.ultimaSessione).toBe(2000)
    expect(a.dichiarazione).toBeNull()
  })

  it('ramo vivo senza attività è incluso; ultimaSessione anche fuori finestra', async () => {
    await utente('u1'); await ramo('a', 4); await ramo('z')
    await pv('s0', 'u1', 'a', 50)
    const r = await estraiFinestra(db, { da: DA, a: A })
    const z = r.rami.find((x) => x.id === 'z')!
    expect([z.sessioni, z.utenti, z.sopraSoglia, z.ultimaSessione]).toEqual([0, 0, false, null])
    const a = r.rami.find((x) => x.id === 'a')!
    expect([a.generazione, a.sessioni, a.ultimaSessione]).toEqual([4, 0, 50])
  })

  it('400 input sulla stessa sessione e selettore: una bozza con l\'ultimo testo', async () => {
    await utente('u1'); await ramo('a')
    for (let i = 0; i < 400; i++) {
      await ev({ s: 's1', u: 'u1', type: 'input', selector: '#t', text: `t${i}`, meta: { len: i }, cts: 3000 + i, seq: i, at: 5000 })
    }
    const r = await estraiFinestra(db, { da: DA, a: A })
    expect(r.rami[0].bozze).toEqual([{ sessione: 's1', utente: 'u1', selettore: '#t', testo: 't399', len: 399 }])
  })

  it('click, errori, scroll, demografia', async () => {
    await utente('u1'); await utente('u2'); await ramo('a')
    await ev({ s: 's1', u: 'u1', selector: '#ok', text: 'Ok' })
    await ev({ s: 's1', u: 'u1', selector: '#ok', text: 'Ok' })
    await ev({ s: 's2', u: 'u2', selector: '#ok', text: 'Ok' })
    await ev({ s: 's1', u: 'u1', type: 'error', text: 'boom' })
    await ev({ s: 's1', u: 'u1', type: 'scroll', text: '30' })
    await ev({ s: 's1', u: 'u1', type: 'scroll', text: '80' })
    const a = (await estraiFinestra(db, { da: DA, a: A })).rami[0]
    expect(a.click).toEqual([{ selettore: '#ok', testo: 'Ok', n: 3, utenti: 2, perUtente: { u1: 2, u2: 1 } }])
    expect(a.errori).toEqual([{ testo: 'boom', n: 1 }])
    expect(a.scroll).toEqual([{ sessione: 's1', max: 80 }])
    expect(a.demografia.u1).toEqual({ sex: 'F', age_band: '25-34', education: 'laurea', profession: 'dev' })
    expect(Object.keys(a.demografia).sort()).toEqual(['u1', 'u2'])
  })

  it('utenteSessione collega ogni sessione del ramo alla sua persona, sonda esclusa', async () => {
    await utente('u1'); await utente('u2'); await utente('hc', 'hc_probe'); await ramo('a'); await ramo('b')
    await pv('s1', 'u1', 'a', 2000); await pv('s2', 'u2', 'a', 2000); await pv('s3', 'u1', 'a', 2000)
    await pv('sb', 'u2', 'b', 2000); await pv('hp', 'hc', 'a', 2000)
    const r = await estraiFinestra(db, { da: DA, a: A })
    expect(r.rami[0].utenteSessione).toEqual({ s1: 'u1', s2: 'u2', s3: 'u1' })
    expect(r.rami[1].utenteSessione).toEqual({ sb: 'u2' })
  })

  it('demografia: solo le caratteristiche attive; segmentiFork nell\'estratto', async () => {
    await db.execute(`INSERT INTO users (id, nickname, pin_hash, pin_salt, sex, age_band, education, profession, consent_at, created_at)
                      VALUES ('u1', 'u1', 'h', 's', 'F', '55-64', 'diploma', 'sanità', 0, 0)`)
    await ramo('a'); await pv('s1', 'u1', 'a', 2000)
    const tutte = await estraiFinestra(db, { da: DA, a: A })
    expect(tutte.segmentiFork).toEqual(['sex', 'age_band', 'education', 'profession'])
    expect(tutte.rami[0].segmentiFork).toEqual(['sex', 'age_band', 'education', 'profession'])
    expect(tutte.rami[0].demografia.u1).toEqual({ sex: 'F', age_band: '55-64', education: 'diploma', profession: 'sanità' })

    const soloSesso = await estraiFinestra(db, { da: DA, a: A, segmenti: ['sex'] })
    expect(soloSesso.segmentiFork).toEqual(['sex'])
    expect(soloSesso.rami[0].demografia.u1).toEqual({ sex: 'F' })

    const spento = await estraiFinestra(db, { da: DA, a: A, segmenti: [] })
    expect(spento.segmentiFork).toEqual([])
    expect(spento.rami[0].demografia).toEqual({ u1: {} })
    expect(JSON.stringify(spento)).not.toContain('55-64')
  })

  it('riepilogo.json riporta segmentiFork', async () => {
    await utente('u1'); await ramo('a')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'estrai-'))
    try {
      const riep = scriviEstratto(dir, await estraiFinestra(db, { da: DA, a: A, segmenti: ['sex', 'education'] }))
      expect(riep.segmentiFork).toEqual(['sex', 'education'])
      expect(JSON.parse(fs.readFileSync(path.join(dir, 'riepilogo.json'), 'utf8')).segmentiFork).toEqual(['sex', 'education'])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('rage click e sessioni brevi; durate', async () => {
    await utente('u1'); await ramo('a')
    for (let i = 0; i < 5; i++) await ev({ s: 's1', u: 'u1', selector: '#x', cts: 10000 + i * 900 })
    for (let i = 0; i < 4; i++) await ev({ s: 's2', u: 'u1', selector: '#y', cts: 10000 + i * 900 })
    await ev({ s: 's3', u: 'u1', selector: '#z', cts: 10000 })
    await ev({ s: 's3', u: 'u1', selector: '#z', cts: 40000 })
    const a = (await estraiFinestra(db, { da: DA, a: A })).rami[0]
    expect(a.frustrazione.rageClick).toEqual([{ selettore: '#x', sessione: 's1' }])
    expect(a.frustrazione.sessioniBrevi).toBe(2)
    expect(a.durate).toEqual([{ sessione: 's1', ms: 3600 }, { sessione: 's2', ms: 2700 }, { sessione: 's3', ms: 30000 }])
  })

  it('documenti: totale, nuovi, campi, ultimi (max 20)', async () => {
    await ramo('a'); await ramo('b')
    for (let i = 0; i < 25; i++) {
      await db.execute({
        sql: `INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a) VALUES ('a', 'note', ?, ?, 'u9', ?)`,
        args: [`d${i}`, JSON.stringify(i === 24 ? { t: 'x', extra: 1 } : { t: 'x' }), i < 10 ? 10 + i : 5000 + i],
      })
    }
    await db.execute(`INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a) VALUES ('b', 'altro', 'z', '{}', 'u', 5000)`)
    const r = await estraiFinestra(db, { da: DA, a: A })
    const d = r.rami[0].documenti
    expect(d).toHaveLength(1)
    expect(d[0]).toMatchObject({ collezione: 'note', totale: 25, nuovi: 15 })
    expect(d[0].ultimi).toHaveLength(20)
    expect(d[0].campi.sort()).toEqual(['extra', 't'])
    // L'autore è l'id interno dell'utente, lo stesso di `bozze` e `demografia`.
    expect(d[0].ultimi[0]).toEqual({
      id: 'd24', creato_a: 5024, autore: 'u9', modificato_da: null, modificato_a: null, dati: { t: 'x', extra: 1 },
    })
    expect(r.rami[1].documenti[0]).toMatchObject({ collezione: 'altro', totale: 1, nuovi: 1 })
  })

  it('documenti creati dalla sonda: fuori da totale, nuovi, campi e ultimi', async () => {
    await utente('u1'); await utente('hc', 'hc_probe'); await ramo('a')
    const doc = (id: string, autore: string, dati: object, quando: number) => db.execute({
      sql: `INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a) VALUES ('a', 'note', ?, ?, ?, ?)`,
      args: [id, JSON.stringify(dati), autore, quando],
    })
    await doc('vero-vecchio', 'u1', { t: 'x' }, 10)
    await doc('vero-nuovo', 'u1', { t: 'y' }, 5000)
    await doc('sonda-1', 'hc', { sonda: 1 }, 5001)
    await doc('sonda-2', 'hc', { sonda: 2 }, 6000)
    await db.execute(`INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a) VALUES ('a', 'solo-sonda', 'z', '{}', 'hc', 5000)`)
    const r = await estraiFinestra(db, { da: DA, a: A })
    const d = r.rami[0].documenti
    expect(d.map((x) => x.collezione)).toEqual(['note'])
    expect(d[0]).toMatchObject({ totale: 2, nuovi: 1, campi: ['t'] })
    expect((d[0].ultimi as { id: string }[]).map((x) => x.id)).toEqual(['vero-nuovo', 'vero-vecchio'])
  })

  it('un documento della sonda che una persona ha modificato è stato condiviso: si vede, senza autore', async () => {
    await utente('u1'); await utente('hc', 'hc_probe'); await ramo('a')
    const doc = (id: string, autore: string, quando: number, da: string | null = null, il: number | null = null) => db.execute({
      sql: `INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a, modificato_da_utente, modificato_a)
            VALUES ('a', 'gettoni', ?, '{"x":0.5}', ?, ?, ?, ?)`,
      args: [id, autore, quando, da, il],
    })
    await doc('g1', 'hc', 10, 'u1', 5000)   // posato dalla sonda, spostato da una persona
    await doc('g2', 'hc', 11)               // posato dalla sonda, mai toccato
    await doc('g3', 'hc', 12, 'hc', 13)     // toccato solo dalla sonda
    await doc('p1', 'u1', 4000)
    const r = await estraiFinestra(db, { da: DA, a: A })
    const d = r.rami[0].documenti[0]
    expect(d).toMatchObject({ collezione: 'gettoni', totale: 2, nuovi: 1 })
    // Ordine per ultima attività (creazione o modifica), dalla più recente.
    expect(d.ultimi).toEqual([
      { id: 'g1', creato_a: 10, autore: null, modificato_da: 'u1', modificato_a: 5000, dati: { x: 0.5 } },
      { id: 'p1', creato_a: 4000, autore: 'u1', modificato_da: null, modificato_a: null, dati: { x: 0.5 } },
    ])
  })

  it('l\'ultimo a modificare un documento, se è la sonda, non compare', async () => {
    await utente('u1'); await utente('hc', 'hc_probe'); await ramo('a')
    await db.execute(`INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a, modificato_da_utente, modificato_a)
                      VALUES ('a', 'gettoni', 'p1', '{}', 'u1', 10, 'hc', 20)`)
    const r = await estraiFinestra(db, { da: DA, a: A })
    expect(r.rami[0].documenti[0].ultimi[0]).toMatchObject({ autore: 'u1', modificato_da: null, modificato_a: 20 })
  })

  it('lobby: primo pageview su /b/<id> dopo un pageview su /lobby', async () => {
    await utente('u1'); await ramo('a'); await ramo('b')
    await pv('s1', 'u1', null, 2000); await pv('s1', 'u1', 'a', 2100)
    await pv('s2', 'u1', 'a', 2000)
    await pv('s3', 'u1', 'b', 2000); await pv('s3', 'u1', null, 2100); await pv('s3', 'u1', 'b', 2200)
    const r = await estraiFinestra(db, { da: DA, a: A })
    expect(r.lobby).toEqual({ a: 1, b: 0 })
  })

  it('dichiarazione dal file del ramo', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rami-'))
    process.env.RAMI_DIR = dir
    try {
      await ramo('a')
      const r = await estraiFinestra(db, { da: DA, a: A })
      expect(r.rami[0].dichiarazione).toBeNull()
      fs.mkdirSync(path.join(dir, 'a'))
      fs.copyFileSync(path.resolve('semi/esempio/index.html'), path.join(dir, 'a', 'index.html'))
      const r2 = await estraiFinestra(db, { da: DA, a: A })
      expect(r2.rami[0].dichiarazione?.nome).toBeTruthy()
      expect(Array.isArray(r2.rami[0].dichiarazione?.leve)).toBe(true)
    } finally {
      delete process.env.RAMI_DIR
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('finestra', () => {
  it('ultimaFinestra', async () => {
    expect(await ultimaFinestra(db)).toBe(0)
    expect(await chiudiFinestra(db, { da: 1, a: 5, esecutore: 'locale' })).toEqual({ chiusa: true })
    expect(await ultimaFinestra(db)).toBe(5)
  })

  it('estrarre non chiude la finestra', async () => {
    await estraiFinestra(db, { da: 0, a: 5 })
    expect(await ultimaFinestra(db)).toBe(0)
  })

  it('chiudiFinestra è idempotente sulla stessa finestra e rifiuta finestre all\'indietro', async () => {
    await chiudiFinestra(db, { da: 0, a: 10, esecutore: 'locale' })
    expect(await chiudiFinestra(db, { da: 0, a: 10, esecutore: 'locale' })).toEqual({ chiusa: false })
    expect(Number((await db.execute('SELECT COUNT(*) AS n FROM cicli')).rows[0].n)).toBe(1)
    await expect(chiudiFinestra(db, { da: 0, a: 5, esecutore: 'locale' })).rejects.toThrow(/prima dell'ultima/)
    await expect(chiudiFinestra(db, { da: 10, a: 5, esecutore: 'locale' })).rejects.toThrow(/non valida/)
  })
})
