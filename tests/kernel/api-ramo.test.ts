import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { Client } from '@libsql/client'
import { makeTestDb } from './helpers/testdb'
import { initSchema } from '@/lib/kernel/db'
import { gestisciApiRamo } from '@/lib/kernel/api-ramo'
import { creaLimitatoreScritture, type LimitatoreScritture } from '@/lib/kernel/limite-scritture'

let client: Client
let cleanup: () => void
let limitatore: LimitatoreScritture
beforeEach(async () => {
  limitatore = creaLimitatoreScritture()
  process.env.SESSION_SECRET = 'segreto-di-test-lungo'
  ;({ client, cleanup } = await makeTestDb())
  await initSchema(client)
  await client.execute({
    sql: `INSERT INTO branches (id, status, parent_id, born_generation, current_generation, created_at) VALUES (?, ?, NULL, 0, 0, ?)`,
    args: ['r', 'alive', Date.now()],
  })
  await client.execute({
    sql: `INSERT INTO branches (id, status, parent_id, born_generation, current_generation, created_at) VALUES (?, ?, NULL, 0, 0, ?)`,
    args: ['vecchio', 'archived', Date.now()],
  })
})
afterEach(() => cleanup())

type Doc = { id: string; dati: Record<string, unknown> }
const base = { ramo: 'r', collezione: 'note', userId: 'u1' as string | null }
const chiama = (r: Record<string, unknown>, o: Parameters<typeof gestisciApiRamo>[2] = {}) =>
  gestisciApiRamo(client, { metodo: 'GET', ...base, ...r } as Parameters<typeof gestisciApiRamo>[1], { limitatore, ...o })

describe('gestisciApiRamo', () => {
  it('POST crea → 201, GET singolo → 200, 404 se assente', async () => {
    const c = await chiama({ metodo: 'POST', corpo: { dati: { t: 'x' }, id: 'k' } })
    expect(c.stato).toBe(201)
    expect((c.corpo as { documento: Doc }).documento.id).toBe('k')
    const g = await chiama({ doc: 'k' })
    expect(g.stato).toBe(200)
    expect((g.corpo as { documento: Doc }).documento.dati).toEqual({ t: 'x' })
    const n = await chiama({ doc: 'zz' })
    expect(n).toEqual({ stato: 404, corpo: { errore: 'non_trovato' } })
  })

  it('GET elenco con limite, ordine, dopo', async () => {
    for (const id of ['a', 'b', 'c']) await chiama({ metodo: 'POST', corpo: { dati: {}, id } })
    const e = await chiama({ query: new URLSearchParams('ordine=-creato_a&limite=2') })
    expect(e.stato).toBe(200)
    const docs = (e.corpo as { documenti: (Doc & { creato_a: number })[] }).documenti
    expect(docs.map(d => d.id)).toEqual(['c', 'b'])
    const d2 = await chiama({ query: new URLSearchParams(`dopo=${docs[1].creato_a}`) })
    expect((d2.corpo as { documenti: Doc[] }).documenti.map(d => d.id)).toEqual(['c'])
  })

  it('query non valide → 400', async () => {
    for (const q of ['limite=abc', 'ordine=x', 'dopo=zz']) {
      expect(await chiama({ query: new URLSearchParams(q) })).toEqual({ stato: 400, corpo: { errore: 'non_valido' } })
    }
  })

  it('POST su id esistente → 409', async () => {
    await chiama({ metodo: 'POST', corpo: { dati: {}, id: 'k' } })
    expect((await chiama({ metodo: 'POST', corpo: { dati: {}, id: 'k' } })).stato).toBe(409)
  })

  it('corpo mancante o malformato → 400', async () => {
    expect((await chiama({ metodo: 'POST', corpo: null })).stato).toBe(400)
    expect((await chiama({ metodo: 'POST', corpo: { dati: [] } })).stato).toBe(400)
    expect((await chiama({ metodo: 'PATCH', doc: 'k', corpo: {} })).stato).toBe(400)
  })

  it('PATCH unisce i campi; 404 se assente', async () => {
    await chiama({ metodo: 'POST', corpo: { dati: { a: 1 }, id: 'k' } })
    const p = await chiama({ metodo: 'PATCH', doc: 'k', corpo: { campi: { b: 2 } } })
    expect(p.stato).toBe(200)
    expect((p.corpo as { documento: Doc }).documento.dati).toEqual({ a: 1, b: 2 })
    expect((await chiama({ metodo: 'PATCH', doc: 'zz', corpo: { campi: { b: 2 } } })).stato).toBe(404)
  })

  it('incrementa → 200; delta non numerico → 400', async () => {
    const i = await chiama({ metodo: 'POST', doc: 'k', azione: 'incrementa', corpo: { campo: 'n', delta: 2 } })
    expect(i.stato).toBe(200)
    expect((i.corpo as { documento: Doc }).documento.dati).toEqual({ n: 2 })
    const b = await chiama({ metodo: 'POST', doc: 'k', azione: 'incrementa', corpo: { campo: 'n', delta: 'x' } })
    expect(b).toEqual({ stato: 400, corpo: { errore: 'non_valido' } })
  })

  it('troppo grande → 400', async () => {
    const r = await chiama({ metodo: 'POST', corpo: { dati: { s: 'x'.repeat(20000) } } })
    expect(r).toEqual({ stato: 400, corpo: { errore: 'troppo_grande' } })
  })

  it('senza sessione → 401', async () => {
    expect(await chiama({ userId: null })).toEqual({ stato: 401, corpo: { errore: 'non_autenticato' } })
  })

  it('ramo inesistente o archived → 404', async () => {
    expect((await chiama({ ramo: 'boh' })).stato).toBe(404)
    expect((await chiama({ ramo: 'vecchio' })).stato).toBe(404)
  })

  it('metodi fuori contratto → 405', async () => {
    expect(await chiama({ metodo: 'DELETE', doc: 'k' })).toEqual({ stato: 405, corpo: { errore: 'metodo_non_consentito' } })
    expect((await chiama({ metodo: 'PUT' })).stato).toBe(405)
  })

  it('frequenza di scrittura: oltre la raffica → 429 troppe_richieste, poi si ricarica; GET non conta', async () => {
    let t = 1_000_000
    const lim = creaLimitatoreScritture({ raffica: 3, ricaricaAlSecondo: 2, ora: () => t })
    const scrivi = (userId = 'u1', ramo = 'r') =>
      chiama({ metodo: 'POST', doc: 'k', azione: 'incrementa', corpo: { campo: 'n', delta: 1 }, userId, ramo }, { limitatore: lim })
    for (let i = 0; i < 3; i++) expect((await scrivi()).stato).toBe(200)
    expect(await scrivi()).toEqual({ stato: 429, corpo: { errore: 'troppe_richieste' } })
    expect((await chiama({ metodo: 'PATCH', doc: 'k', corpo: { campi: { a: 1 } } }, { limitatore: lim })).stato).toBe(429)
    expect((await chiama({ metodo: 'POST', corpo: { dati: {} } }, { limitatore: lim })).stato).toBe(429)
    expect((await chiama({ doc: 'k' }, { limitatore: lim })).stato).toBe(200)
    // altro utente: secchio separato
    expect((await scrivi('u2')).stato).toBe(200)
    t += 500 // +1 gettone
    expect((await scrivi()).stato).toBe(200)
    expect((await scrivi()).stato).toBe(429)
    const doc = await chiama({ doc: 'k' }, { limitatore: lim })
    expect((doc.corpo as { documento: Doc }).documento.dati).toEqual({ n: 5 })
  })

  it('limiti di collezioni e campo non numerico → 413 pieno e 400 non_valido', async () => {
    const o = { limiti: { maxCollezioni: 1 } }
    expect((await chiama({ metodo: 'POST', corpo: { dati: { s: 'x' }, id: 'k' } }, o)).stato).toBe(201)
    expect(await chiama({ metodo: 'POST', collezione: 'altra', corpo: { dati: {} } }, o))
      .toEqual({ stato: 413, corpo: { errore: 'pieno' } })
    expect(await chiama({ metodo: 'POST', doc: 'k', azione: 'incrementa', corpo: { campo: 's', delta: 1 } }, o))
      .toEqual({ stato: 400, corpo: { errore: 'non_valido' } })
  })
})
