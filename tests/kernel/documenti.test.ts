import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { Client } from '@libsql/client'
import { makeTestDb } from './helpers/testdb'
import { initSchema } from '@/lib/kernel/db'
import { autoreOpaco } from '@/lib/kernel/autore'
import {
  ErroreDocumenti, creaDocumento, leggiDocumento, aggiornaDocumento,
  incrementaCampo, elencaDocumenti, copiaDocumenti,
} from '@/lib/kernel/documenti'

let client: Client
let cleanup: () => void
beforeEach(async () => {
  process.env.SESSION_SECRET = 'segreto-di-test-lungo'
  ;({ client, cleanup } = await makeTestDb())
  await initSchema(client)
})
afterEach(() => cleanup())

const base = { ramo: 'a', collezione: 'note' }

async function codice(p: Promise<unknown>): Promise<string | undefined> {
  try { await p } catch (e) { return e instanceof ErroreDocumenti ? e.codice : 'altro' }
  return undefined
}

describe('documenti', () => {
  it('crea con id generato, autore opaco e mio', async () => {
    const d = await creaDocumento(client, { ...base, userId: 'u1', dati: { t: 'x' } })
    expect(d.id).toBeTruthy()
    expect(d.autore).toBe(await autoreOpaco('u1'))
    expect(d.mio).toBe(true)
    expect(d.modificato_da).toBeNull()
    expect(d.modificato_a).toBeNull()
    const altro = await leggiDocumento(client, { ...base, id: d.id, userId: 'u2' })
    expect(altro?.mio).toBe(false)
    expect(altro?.dati).toEqual({ t: 'x' })
    expect(await leggiDocumento(client, { ...base, id: 'zz', userId: 'u1' })).toBeNull()
  })

  it('id esistente → esiste', async () => {
    await creaDocumento(client, { ...base, userId: 'u1', dati: {}, id: 'k' })
    expect(await codice(creaDocumento(client, { ...base, userId: 'u1', dati: {}, id: 'k' }))).toBe('esiste')
  })

  it('aggiorna unisce i campi da altro utente', async () => {
    const d = await creaDocumento(client, { ...base, userId: 'u1', dati: { a: 1, b: 2 } })
    const r = await aggiornaDocumento(client, { ...base, id: d.id, userId: 'u2', campi: { b: 3 } })
    expect(r.dati).toEqual({ a: 1, b: 3 })
    expect(r.autore).toBe(await autoreOpaco('u1'))
    expect(r.modificato_da).toBe(await autoreOpaco('u2'))
    expect(r.modificato_a).not.toBeNull()
    expect(r.mio).toBe(false)
  })

  it('aggiorna assente → non_trovato', async () => {
    expect(await codice(aggiornaDocumento(client, { ...base, id: 'no', userId: 'u1', campi: { a: 1 } }))).toBe('non_trovato')
  })

  it('incrementa crea e somma in concorrenza', async () => {
    const d = await incrementaCampo(client, { ...base, id: 'c', userId: 'u1', campo: 'n', delta: 5 })
    expect(d.dati).toEqual({ n: 5 })
    await Promise.all(Array.from({ length: 50 }, () =>
      incrementaCampo(client, { ...base, id: 'c2', userId: 'u1', campo: 'n', delta: 1 })))
    expect((await leggiDocumento(client, { ...base, id: 'c2', userId: 'u1' }))?.dati.n).toBe(50)
    const u = await incrementaCampo(client, { ...base, id: 'c', userId: 'u2', campo: 'n', delta: 1 })
    expect(u.dati.n).toBe(6)
    expect(u.modificato_da).toBe(await autoreOpaco('u2'))
  })

  it('incrementa rifiuta campo e delta non validi', async () => {
    expect(await codice(incrementaCampo(client, { ...base, id: 'c', userId: 'u', campo: "a.b", delta: 1 }))).toBe('non_valido')
    expect(await codice(incrementaCampo(client, { ...base, id: 'c', userId: 'u', campo: 'a', delta: NaN }))).toBe('non_valido')
  })

  it('limiti e validazione', async () => {
    expect(await codice(creaDocumento(client, { ...base, userId: 'u', dati: { x: 'a'.repeat(16400) } }))).toBe('troppo_grande')
    expect(await codice(creaDocumento(client, { ...base, collezione: 'Note!', userId: 'u', dati: {} }))).toBe('non_valido')
    expect(await codice(creaDocumento(client, { ...base, userId: 'u', dati: {}, id: 'a b' }))).toBe('non_valido')
    expect(await codice(aggiornaDocumento(client, { ...base, id: 'x'.repeat(65), userId: 'u', campi: {} }))).toBe('non_valido')
    const lim = { limiti: { maxDocumenti: 2 } }
    await creaDocumento(client, { ...base, userId: 'u', dati: {}, ...lim })
    await creaDocumento(client, { ...base, userId: 'u', dati: {}, ...lim })
    expect(await codice(creaDocumento(client, { ...base, userId: 'u', dati: {}, ...lim }))).toBe('pieno')
    expect(await codice(incrementaCampo(client, { ...base, id: 'nuovo', userId: 'u', campo: 'n', delta: 1, ...lim }))).toBe('pieno')
  })

  it('elenca con ordine, limite e dopo', async () => {
    for (let i = 1; i <= 5; i++) {
      await client.execute({
        sql: `INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a) VALUES ('a','note',?,?,?,?)`,
        args: [`d${i}`, JSON.stringify({ i }), 'u1', i * 100],
      })
    }
    const asc = await elencaDocumenti(client, { ...base, userId: 'u1' })
    expect(asc.map(d => d.id)).toEqual(['d1', 'd2', 'd3', 'd4', 'd5'])
    const desc = await elencaDocumenti(client, { ...base, userId: 'u1', ordine: '-creato_a', limite: 2 })
    expect(desc.map(d => d.id)).toEqual(['d5', 'd4'])
    const dopo = await elencaDocumenti(client, { ...base, userId: 'u1', dopo: 300 })
    expect(dopo.map(d => d.id)).toEqual(['d4', 'd5'])
    const dopoDesc = await elencaDocumenti(client, { ...base, userId: 'u1', ordine: '-creato_a', dopo: 300 })
    expect(dopoDesc.map(d => d.id)).toEqual(['d2', 'd1'])
    expect(await codice(elencaDocumenti(client, { ...base, userId: 'u1', limite: 501 }))).toBeUndefined()
  })

  it('isolamento tra rami', async () => {
    await creaDocumento(client, { ...base, userId: 'u1', dati: {} })
    expect(await elencaDocumenti(client, { ramo: 'b', collezione: 'note', userId: 'u1' })).toEqual([])
  })

  it('copiaDocumenti mantiene autore e timestamp', async () => {
    const d = await creaDocumento(client, { ...base, userId: 'u1', dati: { q: 1 }, id: 'x' })
    await creaDocumento(client, { ...base, collezione: 'altra', userId: 'u2', dati: {} })
    expect(await copiaDocumenti(client, 'a', 'b')).toBe(2)
    const c = await leggiDocumento(client, { ramo: 'b', collezione: 'note', id: 'x', userId: 'u1' })
    expect(c?.dati).toEqual({ q: 1 })
    expect(c?.creato_a).toBe(d.creato_a)
    expect(c?.mio).toBe(true)
    expect(await copiaDocumenti(client, 'zz', 'b')).toBe(0)
  })

  it('incrementa non supera il limite di byte e non persiste', async () => {
    const lim = { limiti: { maxByte: 40 } }
    await incrementaCampo(client, { ...base, id: 'g', userId: 'u', campo: 'aaaa', delta: 1, ...lim })
    expect(await codice(incrementaCampo(client, { ...base, id: 'g', userId: 'u', campo: 'b'.repeat(40), delta: 1, ...lim }))).toBe('troppo_grande')
    expect((await leggiDocumento(client, { ...base, id: 'g', userId: 'u' }))?.dati).toEqual({ aaaa: 1 })
    expect(await codice(incrementaCampo(client, { ...base, id: 'nuovo', userId: 'u', campo: 'c'.repeat(40), delta: 1, ...lim }))).toBe('troppo_grande')
    expect(await leggiDocumento(client, { ...base, id: 'nuovo', userId: 'u' })).toBeNull()
  })

  it('aggiorna e incrementa concorrenti sullo stesso documento non perdono scritture', async () => {
    await creaDocumento(client, { ...base, userId: 'u', dati: { n: 0 }, id: 'cas' })
    const k = { ...base, id: 'cas', userId: 'u' }
    await Promise.all([
      ...Array.from({ length: 30 }, () => incrementaCampo(client, { ...k, campo: 'n', delta: 1 })),
      ...Array.from({ length: 30 }, (_, i) => aggiornaDocumento(client, { ...k, campi: { [`f${i}`]: i } })),
    ])
    const dati = (await leggiDocumento(client, k))!.dati
    expect(dati.n).toBe(30)
    for (let i = 0; i < 30; i++) expect(dati[`f${i}`]).toBe(i)
  })

  it('aggiorna resta un merge superficiale: null sovrascrive, gli oggetti si sostituiscono', async () => {
    await creaDocumento(client, { ...base, userId: 'u', dati: { a: { x: 1, y: 2 }, b: 1 }, id: 's' })
    const r = await aggiornaDocumento(client, { ...base, id: 's', userId: 'u', campi: { a: { x: 3 }, b: null } })
    expect(r.dati).toEqual({ a: { x: 3 }, b: null })
  })

  it('incrementa su un campo non numerico → non_valido e il documento resta intatto', async () => {
    await creaDocumento(client, { ...base, userId: 'u', dati: { s: 'abc', o: { q: 1 }, z: null }, id: 't' })
    const k = { ...base, id: 't', userId: 'u' }
    expect(await codice(incrementaCampo(client, { ...k, campo: 's', delta: 1 }))).toBe('non_valido')
    expect(await codice(incrementaCampo(client, { ...k, campo: 'o', delta: 1 }))).toBe('non_valido')
    expect((await leggiDocumento(client, k))?.dati).toEqual({ s: 'abc', o: { q: 1 }, z: null })
    // null e campo assente partono da 0
    expect((await incrementaCampo(client, { ...k, campo: 'z', delta: 2 })).dati.z).toBe(2)
    expect((await incrementaCampo(client, { ...k, campo: 'nuovo', delta: 0.5 })).dati.nuovo).toBe(0.5)
  })

  it('limite di documenti non superato con creazioni concorrenti; incrementa su esistente in collezione piena', async () => {
    const lim = { limiti: { maxDocumenti: 5 } }
    await incrementaCampo(client, { ...base, id: 'cont', userId: 'u', campo: 'n', delta: 1, ...lim })
    const esiti = await Promise.all(Array.from({ length: 20 }, () =>
      codice(creaDocumento(client, { ...base, userId: 'u', dati: {}, ...lim }))))
    expect(esiti.filter(e => e === undefined)).toHaveLength(4)
    expect(esiti.filter(e => e === 'pieno')).toHaveLength(16)
    expect(await elencaDocumenti(client, { ...base, userId: 'u' })).toHaveLength(5)
    expect((await incrementaCampo(client, { ...base, id: 'cont', userId: 'u', campo: 'n', delta: 1, ...lim })).dati.n).toBe(2)
  })

  it('limite di collezioni per ramo: nuova collezione oltre il limite → pieno', async () => {
    const lim = { limiti: { maxCollezioni: 2 } }
    await creaDocumento(client, { ...base, collezione: 'c1', userId: 'u', dati: {}, ...lim })
    await incrementaCampo(client, { ...base, collezione: 'c2', id: 'x', userId: 'u', campo: 'n', delta: 1, ...lim })
    expect(await codice(creaDocumento(client, { ...base, collezione: 'c3', userId: 'u', dati: {}, ...lim }))).toBe('pieno')
    expect(await codice(incrementaCampo(client, { ...base, collezione: 'c3', id: 'x', userId: 'u', campo: 'n', delta: 1, ...lim }))).toBe('pieno')
    // collezioni esistenti continuano ad accettare documenti; altri rami non sono toccati
    await creaDocumento(client, { ...base, collezione: 'c1', userId: 'u', dati: {}, ...lim })
    await creaDocumento(client, { ramo: 'b', collezione: 'c3', userId: 'u', dati: {}, ...lim })
  })

  it('creato_a strettamente crescente: paginazione con dopo vede ogni documento una volta', async () => {
    const ids: string[] = []
    for (let i = 0; i < 12; i++) ids.push((await creaDocumento(client, { ...base, userId: 'u', dati: { i } })).id)
    ids.push((await incrementaCampo(client, { ...base, id: 'inc', userId: 'u', campo: 'n', delta: 1 })).id)
    for (const ordine of ['creato_a', '-creato_a'] as const) {
      const visti: string[] = []
      let dopo: number | undefined
      for (;;) {
        const pag = await elencaDocumenti(client, { ...base, userId: 'u', limite: 1, ordine, dopo })
        if (!pag.length) break
        visti.push(pag[0].id)
        dopo = pag[0].creato_a
      }
      expect([...visti].sort()).toEqual([...ids].sort())
    }
  })
})
