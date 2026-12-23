import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { conRamoFinto, documentiAnteprima, guardaPagina, guardaRamo, personaConPiuStoria, rigaFoto, scriptRamoFinto, type DocAnteprima } from '@/lib/ciclo/guarda'
import { makeTestDb } from '../kernel/helpers/testdb'

const doc = (id: string, creato_a: number, dati: object = {}): DocAnteprima => ({
  id, dati, autore: 'p', mio: false, creato_a, modificato_da: null, modificato_a: null,
})

type Finestra = { ramo: Record<string, (...a: unknown[]) => unknown> & { locale: Record<string, (...a: unknown[]) => unknown> } }
function ramoDa(documenti: Record<string, DocAnteprima[]>): Finestra['ramo'] {
  const finestra = {} as Finestra
  new Function('window', scriptRamoFinto(documenti))(finestra)
  return finestra.ramo
}

describe('ramo finto per l\'anteprima', () => {
  it('elenca con ordine, limite e dopo come il kernel', async () => {
    const r = ramoDa({ note: [doc('b', 20), doc('a', 10), doc('c', 30)] })
    const ids = (d: unknown) => (d as DocAnteprima[]).map((x) => x.id)
    expect(ids(await r.elenca('note'))).toEqual(['a', 'b', 'c'])
    expect(ids(await r.elenca('note', { ordine: '-creato_a', limite: 2 }))).toEqual(['c', 'b'])
    expect(ids(await r.elenca('note', { dopo: 10 }))).toEqual(['b', 'c'])
    expect(ids(await r.elenca('note', { ordine: '-creato_a', dopo: 30 }))).toEqual(['b', 'a'])
    expect(await r.elenca('vuota')).toEqual([])
  })

  it('leggi, crea, aggiorna e incrementa lavorano in memoria', async () => {
    const r = ramoDa({ note: [doc('a', 10, { x: 1 })] })
    expect(await r.leggi('note', 'manca')).toBeNull()
    expect(await r.leggi('note', 'a')).toMatchObject({ dati: { x: 1 } })
    await expect(r.crea('note', {}, 'a')).rejects.toMatchObject({ codice: 'esiste' })
    const nuovo = await r.crea('note', { t: 'ciao' }) as DocAnteprima
    expect(nuovo).toMatchObject({ dati: { t: 'ciao' }, mio: true })
    expect(await r.aggiorna('note', 'a', { y: 2 })).toMatchObject({ dati: { x: 1, y: 2 } })
    await expect(r.aggiorna('note', 'manca', {})).rejects.toMatchObject({ codice: 'non_trovato' })
    expect(await r.incrementa('conta', 'c', 'n')).toMatchObject({ dati: { n: 1 } })
    expect(await r.incrementa('conta', 'c', 'n', 2)).toMatchObject({ dati: { n: 3 } })
    expect(typeof r.io()).toBe('string')
    r.locale.set('k', { v: 1 })
    expect(r.locale.get('k')).toEqual({ v: 1 })
    expect(r.locale.get('altro')).toBeNull()
  })

  it('il ramo finto si inserisce subito dopo <head>, e i dati non chiudono lo script', () => {
    const html = '<!doctype html><html><head><script type="application/json" id="seme">{}</script></head><body></body></html>'
    const out = conRamoFinto(html, { note: [doc('a', 1, { t: '</script><script>alert(1)</script>' })] })
    expect(out.indexOf('w.ramo =')).toBeGreaterThan(out.indexOf('<head>'))
    expect(out.indexOf('w.ramo =')).toBeLessThan(out.indexOf('id="seme"'))
    expect(out).not.toContain('</script><script>alert(1)')
  })
})

describe('documentiAnteprima', () => {
  let teardown: (() => void) | null = null
  afterEach(() => { teardown?.(); teardown = null })

  it('tutti i documenti del ramo, per collezione e in ordine di creazione', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    const { initSchema } = await import('@/lib/kernel/db')
    await initSchema(client)
    const ins = (ramo: string, coll: string, id: string, quando: number) => client.execute({
      sql: `INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a) VALUES (?, ?, ?, '{"a":1}', 'u1', ?)`,
      args: [ramo, coll, id, quando],
    })
    await ins('rosso', 'gettoni', 'g2', 20); await ins('rosso', 'gettoni', 'g1', 10)
    await ins('rosso', 'note', 'n1', 5); await ins('blu', 'gettoni', 'x', 1)
    const d = await documentiAnteprima(client, 'rosso')
    expect(Object.keys(d).sort()).toEqual(['gettoni', 'note'])
    expect(d.gettoni.map((x) => x.id)).toEqual(['g1', 'g2'])
    expect(d.gettoni[0]).toMatchObject({ dati: { a: 1 }, mio: false })
  })
})

describe('guardaPagina', () => {
  let tmp: string
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'guarda-')) })
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

  it('fotografa la pagina con i documenti, su desktop e telefono', async () => {
    const html = `<!doctype html><html><head><title>t</title><link rel="stylesheet" href="/kernel/font.css"></head><body><ul id="l"></ul><script>
      ramo.elenca('note').then(function (d) { d.forEach(function (x) { var li = document.createElement('li'); li.textContent = x.dati.t; document.getElementById('l').appendChild(li) }) })
    </script></body></html>`
    const immagini = await guardaPagina({
      html, documenti: { note: [doc('a', 1, { t: 'ciao' })] }, uscita: path.join(tmp, 'schermo'),
    })
    expect(immagini.map((f) => path.basename(f.file))).toEqual(['schermo-desktop.png', 'schermo-mobile.png'])
    for (const f of immagini) expect(fs.statSync(f.file).size).toBeGreaterThan(1000)
  }, 60_000)

  it('guardaRamo mostra la pagina a una persona nuova e a chi ha più storia, con la sua altezza', async () => {
    const { client, cleanup } = await makeTestDb()
    try {
      const { initSchema } = await import('@/lib/kernel/db')
      await initSchema(client)
      for (const [id, nick] of [['u1', 'u1'], ['u2', 'u2'], ['s', 'hc_probe']]) await client.execute({
        sql: `INSERT INTO users (id, nickname, pin_hash, pin_salt, sex, age_band, education, profession, consent_at, created_at)
              VALUES (?, ?, 'h', 's', 'F', '25-34', 'laurea', 'dev', 0, 0)`, args: [id, nick],
      })
      const ins = (id: string, u: string) => client.execute({
        sql: `INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a) VALUES ('rosso', 'note', ?, '{}', ?, 1)`, args: [id, u],
      })
      for (const i of [1, 2, 3, 4]) await ins(`s${i}`, 's')
      for (const i of [1, 2, 3]) await ins(`a${i}`, 'u1')
      await ins('b1', 'u2')
      expect(await personaConPiuStoria(client, 'rosso')).toBe('u1')
      expect(await personaConPiuStoria(client, 'altro')).toBeNull()

      const html = `<!doctype html><html><head><title>t</title><meta name="viewport" content="width=device-width"></head><body style="margin:0"><script>
        ramo.elenca('note').then(function (d) { d.forEach(function (x) { if (x.mio && x.autore === ramo.io()) { var e = document.createElement('div'); e.style.height = '1000px'; document.body.appendChild(e) } }) })
      </script></body></html>`
      fs.mkdirSync(path.join(tmp, 'rami', 'rosso'), { recursive: true })
      fs.writeFileSync(path.join(tmp, 'rami', 'rosso', 'index.html'), html)
      const opz = { db: client, cwd: tmp, ramo: 'rosso', cartella: '.ciclo/x', env: { RAMI_DIR: path.join(tmp, 'rami') } }
      const foto = await guardaRamo(opz)
      expect(foto.map((f) => [path.basename(f.file), f.altezza])).toEqual([
        ['schermo-attuale-desktop.png', 800], ['schermo-attuale-mobile.png', 844],
        ['schermo-attuale-storia-desktop.png', 3000], ['schermo-attuale-storia-mobile.png', 3000],
      ])
      expect(rigaFoto(foto[3], tmp)).toBe('.ciclo/x/schermo-attuale-storia-mobile.png (pagina alta 3000 px, 3.6 schermate, fotografia tagliata a 2400 px)')
      const sua = await guardaRamo({ ...opz, come: 'u2' })
      expect(sua.map((f) => [path.basename(f.file), f.altezza])).toEqual([['schermo-attuale-persona-desktop.png', 1000], ['schermo-attuale-persona-mobile.png', 1000]])
      await expect(guardaRamo({ ...opz, come: 's' })).rejects.toThrow('Persona sconosciuta')
    } finally { cleanup() }
  }, 60_000)
})
