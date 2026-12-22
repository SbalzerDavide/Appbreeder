import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { Client } from '@libsql/client'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { makeTestDb } from '../kernel/helpers/testdb'
import { initSchema } from '@/lib/kernel/db'
import { costruisciStorico, scriviStorico, type StoricoRamo } from '@/lib/ciclo/storico'

let db: Client
let cleanup: () => void
let tmp: string
const vecchi = { r: process.env.RAMI_DIR, l: process.env.LINEAGE_DIR }
const lin = (...p: string[]) => path.join(tmp, 'lineage', ...p)

const ORA = Date.parse('2026-12-01T00:00:00.000Z')
const H = 3600_000
const iso = (ms: number) => new Date(ms).toISOString()
const marca = (ms: number) => iso(ms).replace(/[:.]/g, '-')

function seme(leve: Record<string, unknown>, corpo = '<p>ciao</p>'): string {
  const dich = {
    nome: 'Prova', descrizione: 'Un seme di prova.',
    leve: Object.entries(leve).map(([nome, valore]) => ({ nome, valore, significato: 'una leva' })),
    librerie: [],
  }
  return [
    '<!doctype html>', '<html lang="it">', '<head>',
    '<script type="application/json" id="seme">', JSON.stringify(dich, null, 2), '</script>',
    '<meta charset="utf-8">', '<title>Prova</title>', '</head>', '<body>', corpo, '</body>', '</html>',
  ].join('\n')
}

function scrivi(p: string, testo: string) {
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, testo)
}

async function utente(id: string, sex: string, age = '25-34', nickname = id) {
  await db.execute({
    sql: `INSERT INTO users (id, nickname, pin_hash, pin_salt, sex, age_band, education, profession, consent_at, created_at)
          VALUES (?, ?, 'h', 's', ?, ?, 'diploma', 'altro', 0, 0)`,
    args: [id, nickname, sex, age],
  })
}
async function ramo(id: string, o: { creato?: number; padre?: string; nascita?: number; gen?: number; archiviato?: number } = {}) {
  await db.execute({
    sql: `INSERT INTO branches (id, status, parent_id, born_generation, current_generation, created_at, archived_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [id, o.archiviato ? 'archived' : 'alive', o.padre ?? null, o.nascita ?? 0, o.gen ?? 0, o.creato ?? ORA, o.archiviato ?? null],
  })
}
/** Generazione registrata come fa `registraGenerazione`: file nella lineage e riga nel DB. */
async function generazione(id: string, n: number, quando: number, html: string, changelog: string, giorno?: number) {
  const testa = `quando: ${iso(quando)}\n${giorno !== undefined ? `giorno: ${giorno}\n` : ''}\n`
  scrivi(lin(id, `gen-${n}`, 'index.html'), html)
  scrivi(lin(id, `gen-${n}`, 'changelog.md'), `${testa}${changelog}\n\nmodello m-prova\n`)
  scrivi(lin(id, `gen-${n}`, 'digest.md'), `${testa}digest\n`)
  await db.execute({
    sql: `INSERT INTO generations (branch_id, number, model, changelog, status, created_at) VALUES (?, ?, 'm-prova', ?, 'alive', ?)`,
    args: [id, n, changelog, quando],
  })
}
async function finestra(da: number, a: number) {
  await db.execute({ sql: `INSERT INTO cicli (da, a, esecutore, eseguito_a) VALUES (?, ?, 'locale', ?)`, args: [da, a, a + H] })
}
let n = 0
async function sessione(ramoId: string, utenteId: string, quando: number, gen = 0, eventi = 1) {
  const s = `s${n}`
  for (let i = 0; i < eventi; i++) {
    await db.execute({
      sql: `INSERT INTO events (id, session_id, user_id, branch_id, generation, type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [`e${n++}`, s, utenteId, ramoId, gen, i === 0 ? 'pageview' : 'click', quando],
    })
  }
}
const CHANGELOG = (perche: string) => `## Osservato\n\nqualcosa\n\n## Cambio\n\nqualcosa\n\n## Perché\n\n${perche}`

beforeEach(async () => {
  ;({ client: db, cleanup } = await makeTestDb())
  await initSchema(db)
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'storico-'))
  process.env.RAMI_DIR = path.join(tmp, 'rami')
  process.env.LINEAGE_DIR = lin()
  n = 0
})
afterEach(() => {
  cleanup()
  fs.rmSync(tmp, { recursive: true, force: true })
  if (vecchi.r === undefined) delete process.env.RAMI_DIR; else process.env.RAMI_DIR = vecchi.r
  if (vecchi.l === undefined) delete process.env.LINEAGE_DIR; else process.env.LINEAGE_DIR = vecchi.l
})

/** Tre notti sul ramo `rosso`: sotto soglia, generazione (amplificazione), scartata. */
async function treNotti(): Promise<StoricoRamo> {
  await utente('u1', 'F'); await utente('u2', 'M'); await utente('u3', 'F'); await utente('hc', 'M', '25-34', 'hc_probe')
  await ramo('rosso', { gen: 1 })
  await generazione('rosso', 0, ORA, seme({ LATO: 12, TITOLO: 'Ciao' }), 'Genesi.')
  // Notte 1 (ORA, ORA+24h]: 2 sessioni → sotto soglia.
  await sessione('rosso', 'u1', ORA + 2 * H); await sessione('rosso', 'u2', ORA + 3 * H)
  await finestra(ORA, ORA + 24 * H)
  // Notte 2: 3 sessioni da 3 persone, poi la gen 1.
  await sessione('rosso', 'u1', ORA + 26 * H, 0, 3); await sessione('rosso', 'u2', ORA + 27 * H); await sessione('rosso', 'u3', ORA + 28 * H)
  await sessione('rosso', 'hc', ORA + 28 * H)
  await finestra(ORA + 24 * H, ORA + 48 * H)
  await generazione('rosso', 1, ORA + 48 * H + 600_000, seme({ LATO: 14, TITOLO: 'Ciao', NUOVA: true }, '<p>ciao</p>\n<p>di più</p>'),
    CHANGELOG('Priorità (b): 141 celle su 144 già toccate. La griglia è il gene premiato.'), 2)
  // Notte 3: sopra soglia, proposta scartata.
  await sessione('rosso', 'u1', ORA + 50 * H, 1); await sessione('rosso', 'u2', ORA + 51 * H, 1); await sessione('rosso', 'u3', ORA + 52 * H, 1)
  await finestra(ORA + 48 * H, ORA + 72 * H)
  scrivi(lin('rosso', 'scartate', `${marca(ORA + 72 * H + 60_000)}-gen-2.md`),
    `# Generazione 2 scartata\n\n- quando: ${iso(ORA + 72 * H + 60_000)}\n- giorno: 3\n- modello: m\n\n## Motivo\n\nIl validatore ha trovato 2 errori.\n\n## Changelog proposto\n\nx\n`)
  const [s] = await costruisciStorico(db, { segmenti: ['sex'] })
  return s
}

describe('costruisciStorico: le notti', () => {
  it('una voce per notte, con sessioni, persone, soglia e gruppi (sonda esclusa)', async () => {
    const s = await treNotti()
    expect(s.ramo).toBe('rosso')
    expect(s.notti.map((x) => [x.sessioni, x.persone, x.sopraSoglia])).toEqual([[2, 2, false], [3, 3, true], [3, 3, true]])
    expect(s.notti[1].gruppi).toEqual({ sex: { F: 2, M: 1 } })
    expect(s.segmentiFork).toEqual(['sex'])
  })

  it('attribuisce ogni esito alla notte giusta; senza esiti: sotto soglia', async () => {
    const s = await treNotti()
    expect(s.notti[0].esiti).toEqual([{ tipo: 'sotto soglia' }])
    expect(s.notti[1].esiti).toEqual([expect.objectContaining({ tipo: 'generazione', generazione: 1, tipoGenerazione: 'amplificazione' })])
    expect(s.notti[2].esiti).toEqual([expect.objectContaining({ tipo: 'scartata', generazione: 2, motivo: 'Il validatore ha trovato 2 errori.' })])
    expect([s.notti[1].giorno, s.notti[2].giorno]).toEqual([2, 3])
  })

  it('sopra soglia senza esiti: «nessun esito»; un guasto è un esito', async () => {
    await utente('u1', 'F'); await utente('u2', 'M')
    await ramo('blu')
    await generazione('blu', 0, ORA, seme({ A: 1 }), 'Genesi.')
    await sessione('blu', 'u1', ORA + H); await sessione('blu', 'u1', ORA + 2 * H); await sessione('blu', 'u2', ORA + 3 * H)
    await finestra(ORA, ORA + 24 * H)
    await sessione('blu', 'u1', ORA + 25 * H); await sessione('blu', 'u1', ORA + 26 * H); await sessione('blu', 'u2', ORA + 27 * H)
    await finestra(ORA + 24 * H, ORA + 48 * H)
    scrivi(lin('blu', 'notti', `${marca(ORA + 48 * H + 1000)}.md`),
      `# Notte non valutata\n\n- quando: ${iso(ORA + 48 * H + 1000)}\n- modello: m\n\nnon valutata: il server non risponde\n\n## Digest\n\nx\n`)
    const [s] = await costruisciStorico(db, { segmenti: [] })
    expect(s.notti[0].esiti).toEqual([{ tipo: 'nessun esito' }])
    expect(s.notti[1].esiti).toEqual([expect.objectContaining({ tipo: 'guasto', motivo: 'il server non risponde' })])
    expect(s.notti[0].gruppi).toEqual({})
  })

  it('l\'archiviazione va alla notte che la segue; dopo, il ramo non ha più notti', async () => {
    await utente('u1', 'F')
    await ramo('blu', { archiviato: ORA + 30 * H })
    await generazione('blu', 0, ORA, seme({ A: 1 }), 'Genesi.')
    scrivi(lin('blu', 'ARCHIVIATO.md'), `# blu archiviato\n\n- quando: ${iso(ORA + 30 * H)}\n\n## Motivo\n\nNessuna sessione da 7 giorni.\n`)
    await finestra(ORA, ORA + 24 * H)
    await finestra(ORA + 24 * H, ORA + 48 * H)
    await finestra(ORA + 48 * H, ORA + 72 * H)
    const [s] = await costruisciStorico(db, { segmenti: [] })
    expect(s.stato).toBe('archived')
    expect(s.notti).toHaveLength(2)
    expect(s.notti[1].esiti).toEqual([expect.objectContaining({ tipo: 'archiviato', motivo: 'Nessuna sessione da 7 giorni.' })])
  })

  it('le notti prima della nascita del ramo non contano', async () => {
    await ramo('blu', { creato: ORA + 30 * H })
    await generazione('blu', 0, ORA + 30 * H, seme({ A: 1 }), 'Genesi.')
    await finestra(ORA, ORA + 24 * H)
    await finestra(ORA + 24 * H, ORA + 48 * H)
    const [s] = await costruisciStorico(db, { segmenti: [] })
    expect(s.notti.map((x) => x.a)).toEqual([ORA + 48 * H])
  })
})

describe('costruisciStorico: le generazioni', () => {
  it('genesi, tipo, leve, righe, motivo e uso', async () => {
    const s = await treNotti()
    const [g0, g1] = s.generazioni
    expect(g0).toMatchObject({ numero: 0, tipo: 'genesi', modello: 'm-prova' })
    expect(g1).toMatchObject({ numero: 1, tipo: 'amplificazione', giorno: 2, modello: 'm-prova' })
    expect(g1.motivo).toBe('Priorità (b): 141 celle su 144 già toccate.')
    expect(g1.leve).toEqual([
      { nome: 'LATO', prima: 12, dopo: 14 },
      { nome: 'NUOVA', prima: null, dopo: true },
    ])
    expect(g1.righe.aggiunte).toBeGreaterThan(0)
    expect(g0.uso).toMatchObject({ sessioni: 5, persone: 3, eventi: { pageview: 5, click: 2 } })
    expect(g0.uso.gruppi).toEqual({ sex: { F: 2, M: 1 } })
    expect(g1.uso).toMatchObject({ sessioni: 3, persone: 3 })
  })

  it('pagina identica: «nessuna modifica»; priorità (a): correzione; senza priorità: modifica', async () => {
    await ramo('blu', { gen: 3 })
    const base = seme({ A: 1 })
    await generazione('blu', 0, ORA, base, 'Genesi.')
    await generazione('blu', 1, ORA + H, base, CHANGELOG('Priorità (c). Per (a): nessun errore. Per (b): nessun limite raggiunto. Altro.'))
    await generazione('blu', 2, ORA + 2 * H, seme({ A: 1 }, '<p>fix</p>'), CHANGELOG('Priorità (a). Click a vuoto sul contenitore. Altro.'))
    await generazione('blu', 3, ORA + 3 * H, seme({ A: 2 }, '<p>fix</p>'), CHANGELOG('Più spazio alla griglia.'))
    const [s] = await costruisciStorico(db, { segmenti: [] })
    expect(s.generazioni.map((g) => g.tipo)).toEqual(['genesi', 'nessuna modifica', 'correzione', 'modifica'])
    // «Priorità (a).» da sola non è un motivo: si prende anche la frase che segue.
    expect(s.generazioni[2].motivo).toBe('Priorità (a): Click a vuoto sul contenitore.')
    // Con (b) o (c) la frase «Per (a): …» spiega perché non è una correzione: si salta.
    expect(s.generazioni[1].motivo).toBe('Priorità (c): Per (b): nessun limite raggiunto.')
    expect(s.generazioni[1].righe).toEqual({ aggiunte: 0, tolte: 0 })
  })

  it('fork: esito nel padre, nascita del figlio confrontata con la pagina del padre', async () => {
    await utente('u1', 'F')
    await ramo('rosso', { gen: 1 })
    await generazione('rosso', 0, ORA, seme({ A: 1 }), 'Genesi.')
    await finestra(ORA, ORA + 24 * H)
    await generazione('rosso', 1, ORA + 24 * H + 1000, seme({ A: 2 }), CHANGELOG('Priorità (b): ok.'))
    await ramo('blu', { creato: ORA + 24 * H + 2000, padre: 'rosso', nascita: 0, gen: 1 })
    scrivi(lin('blu', 'ORIGINE.md'),
      `# Origine di blu\n\n- padre: rosso\n- generazione del padre: 0\n- quando: ${iso(ORA + 24 * H + 2000)}\n- segmento: sex: F\n\n## Motivazione\n\nLe donne scrivono di più.\n`)
    await generazione('blu', 1, ORA + 24 * H + 3000, seme({ A: 1, GRANDE: true }), CHANGELOG('Per il segmento sex: F.'))
    const storici = await costruisciStorico(db, { segmenti: ['sex'] })
    const rosso = storici.find((x) => x.ramo === 'rosso')!
    const blu = storici.find((x) => x.ramo === 'blu')!
    expect(rosso.notti[0].esiti).toEqual([
      expect.objectContaining({ tipo: 'generazione', generazione: 1 }),
      expect.objectContaining({ tipo: 'fork', figlio: 'blu', segmento: 'sex: F' }),
    ])
    expect(blu.padre).toBe('rosso')
    expect(blu.generazioni[0]).toMatchObject({ numero: 1, tipo: 'nascita da fork', leve: [{ nome: 'GRANDE', prima: null, dopo: true }] })
  })

  it('fork annullato: esito nel padre con segmento e motivo', async () => {
    await ramo('rosso')
    await generazione('rosso', 0, ORA, seme({ A: 1 }), 'Genesi.')
    await finestra(ORA, ORA + 24 * H)
    scrivi(lin('rosso', 'fork-annullati', `${marca(ORA + 24 * H + 5)}.md`),
      `# Fork annullato (figlio provvisorio blu)\n\n- quando: ${iso(ORA + 24 * H + 5)}\n- modello: m\n- segmento: sex: M\n\n## Motivazione\n\nx\n\n## Motivo dell'annullamento\n\nIl validatore ha trovato 1 errore.\n\n## Changelog del figlio\n\ny\n`)
    const [s] = await costruisciStorico(db, { segmenti: [] })
    expect(s.notti[0].esiti).toEqual([
      expect.objectContaining({ tipo: 'fork annullato', segmento: 'sex: M', motivo: 'Il validatore ha trovato 1 errore.' }),
    ])
  })
})

describe('scriviStorico', () => {
  it('scrive STORICO.md e storico.json, identici a una seconda esecuzione; aggiorna metrics_json', async () => {
    await treNotti()
    const r = await scriviStorico(db, { segmenti: ['sex'] })
    expect(r.rami).toEqual(['rosso'])
    const md = fs.readFileSync(lin('rosso', 'STORICO.md'), 'utf8')
    const json = fs.readFileSync(lin('rosso', 'storico.json'), 'utf8')
    expect(md).toContain('# Storico di rosso')
    expect(md).toContain('amplificazione')
    expect(md).toContain('LATO 12 → 14')
    expect(md).toContain('sotto soglia')
    expect(md).toContain('scartata')
    expect(JSON.parse(json).ramo).toBe('rosso')
    await scriviStorico(db, { segmenti: ['sex'] })
    expect(fs.readFileSync(lin('rosso', 'STORICO.md'), 'utf8')).toBe(md)
    expect(fs.readFileSync(lin('rosso', 'storico.json'), 'utf8')).toBe(json)
    const m = await db.execute(`SELECT number, metrics_json FROM generations WHERE branch_id = 'rosso' ORDER BY number`)
    expect(JSON.parse(String(m.rows[0].metrics_json))).toMatchObject({ sessioni: 5, persone: 3 })
    expect(JSON.parse(String(m.rows[1].metrics_json))).toMatchObject({ sessioni: 3, persone: 3 })
  })

  it('un ramo senza cartella di lineage non riceve lo storico', async () => {
    await ramo('verde')
    expect((await scriviStorico(db, { segmenti: [] })).rami).toEqual([])
    expect(fs.existsSync(lin('verde'))).toBe(false)
  })
})
