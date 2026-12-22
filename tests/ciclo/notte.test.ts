import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { Client } from '@libsql/client'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { makeTestDb } from '../kernel/helpers/testdb'
import { initSchema } from '@/lib/kernel/db'
import { getBranch } from '@/lib/kernel/branches'
import { semina } from '@/lib/kernel/semi/semina'
import { ultimaFinestra } from '@/lib/ciclo/finestra'
import type { applicaProposta } from '@/lib/ciclo/applica'
import type { forka } from '@/lib/ciclo/fork'
import { avvisoDigest, eseguiNotte, valoriSegreti, type EseguiAgente } from '@/lib/ciclo/notte'

let db: Client
let cleanup: () => void
let prog: string
const vecchi = { r: process.env.RAMI_DIR, l: process.env.LINEAGE_DIR }
const GIORNO_MS = 86_400_000
let ORA: number
let n = 0

const SEME = path.resolve('semi', 'esempio')
const SEGRETO = 'libsql-token-abcdef123456'
const AMBIENTE = { TURSO_KERNEL_TOKEN: SEGRETO, SONDA_PIN: '4242', GITHUB_REPOSITORY: 'davide/experiment-loop', PATH: '/usr/bin:/bin' }
const f = (...p: string[]) => path.join(prog, ...p)

async function utente(id: string) {
  await db.execute({
    sql: `INSERT INTO users (id, nickname, pin_hash, pin_salt, sex, age_band, education, profession, consent_at, created_at)
          VALUES (?, ?, 'h', 's', 'F', '25-34', 'laurea', 'dev', 0, 0)`,
    args: [id, id],
  })
}
/** `sessioni` sessioni sul ramo al momento `at`, alternando gli utenti `u1` e `u2`. */
async function traffico(ramo: string, sessioni: number, at = ORA - 60_000) {
  for (let i = 0; i < sessioni; i++) {
    await db.execute({
      sql: `INSERT INTO events (id, session_id, user_id, branch_id, generation, type, path, client_ts, created_at)
            VALUES (?, ?, ?, ?, 0, 'pageview', ?, ?, ?)`,
      args: [`e${n++}`, `s${n}`, i % 2 ? 'u2' : 'u1', ramo, `/b/${ramo}`, at, at],
    })
  }
}

/** Agente finto: legge LAVORO_DIR dal prompt, chiama `scrivi` e restituisce `risposta`. */
function agenteFinto(
  scrivi: (lavoro: string) => void,
  risposta: unknown = { day: 1, rami: [voce('rosso')], riepilogo: 'ok' },
) {
  return vi.fn<EseguiAgente>(async (prompt, { cwd }) => {
    const m = /LAVORO_DIR: (.+)/.exec(prompt)
    if (!m) throw new Error('LAVORO_DIR assente dal prompt')
    scrivi(path.join(cwd, m[1].trim()))
    return risposta
  })
}
function voce(id: string, extra: Record<string, unknown> = {}) {
  return { id, sopraSoglia: true, proposta: true, forkRichiesto: false, motivazioneFork: null, segmento: null, ...extra }
}
function scriviFile(dir: string, file: Record<string, string>) {
  fs.mkdirSync(dir, { recursive: true })
  for (const [nome, testo] of Object.entries(file)) fs.writeFileSync(path.join(dir, nome), testo)
}
const proposta = (lavoro: string, id = 'rosso') =>
  scriviFile(path.join(lavoro, id), { 'proposta.html': '<html>nuova</html>', 'changelog.md': 'cambio', 'digest.md': 'digest' })

const applicaOk = () => vi.fn<typeof applicaProposta>(async () => ({ applicata: true, generazione: 1 }))
const forkOk = () => vi.fn<typeof forka>(async () => ({ nato: true, figlio: 'blu', generazione: 1 }))

function opz(extra: Record<string, unknown> = {}) {
  return {
    progetto: prog, base: 'http://localhost:3000', modello: 'claude-sonnet-5-5', ora: ORA,
    invito: 'invito', pin: '4242', agente: agenteFinto(() => {}), applica: applicaOk(), fork: forkOk(),
    env: AMBIENTE, ...extra,
  } as Parameters<typeof eseguiNotte>[1]
}

beforeEach(async () => {
  ;({ client: db, cleanup } = await makeTestDb())
  await initSchema(db)
  prog = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'notte-')))
  execFileSync('git', ['init', '-q'], { cwd: prog })
  process.env.RAMI_DIR = f('rami')
  process.env.LINEAGE_DIR = f('lineage')
  ORA = Date.now()
  await semina(db, { percorso: SEME, id: 'rosso' })
  await utente('u1')
  await utente('u2')
})
afterEach(() => {
  cleanup()
  fs.rmSync(prog, { recursive: true, force: true })
  if (vecchi.r === undefined) delete process.env.RAMI_DIR; else process.env.RAMI_DIR = vecchi.r
  if (vecchi.l === undefined) delete process.env.LINEAGE_DIR; else process.env.LINEAGE_DIR = vecchi.l
})

describe('eseguiNotte', () => {
  it('nessun ramo sopra soglia: niente agente, finestra chiusa, estratto scritto', async () => {
    await traffico('rosso', 2)
    const o = opz()
    const r = await eseguiNotte(db, o)
    expect(o.agente).not.toHaveBeenCalled()
    expect(o.applica).not.toHaveBeenCalled()
    expect(r.esiti).toEqual([{ ramo: 'rosso', esito: 'salta' }])
    expect(r.chiusa).toBe(true)
    expect(await ultimaFinestra(db)).toBe(ORA)
    const dir = f('.ciclo', `notte-${ORA}`)
    const riep = JSON.parse(fs.readFileSync(path.join(dir, 'riepilogo.json'), 'utf8'))
    expect(riep).toMatchObject({ da: 0, a: ORA, rami: [{ id: 'rosso', sessioni: 2, sopraSoglia: false }] })
    expect(fs.existsSync(path.join(dir, 'estratto-rosso.json'))).toBe(true)
  })

  it('ramo sopra soglia: un\'unica chiamata all\'agente con le Variabili di digest.md, poi applica con i file scritti', async () => {
    await traffico('rosso', 3)
    const agente = agenteFinto((lavoro) => proposta(lavoro))
    const o = opz({ agente })
    const r = await eseguiNotte(db, o)

    expect(agente).toHaveBeenCalledTimes(1)
    const [prompt, ag] = agente.mock.calls[0]
    expect(ag).toEqual({ cwd: prog, modello: 'claude-sonnet-5-5' })
    expect(prompt).toContain(`- PROGETTO: ${prog}`)
    expect(prompt).toContain(`- ESTRATTO_DIR: .ciclo/notte-${ORA}`)
    expect(prompt).toContain(`- LAVORO_DIR: .ciclo/notte-${ORA}`)
    expect(prompt).toContain('- GIORNO: 1')
    expect(prompt).toContain(path.join(prog, 'engine', 'prompt', 'digest.md'))
    expect(prompt).toContain('in questo ambiente usa lo strumento valida_seme al posto del comando npm')
    expect(prompt).toContain('Con Grep non usare il parametro glob; restringi con path.')

    expect(o.applica).toHaveBeenCalledTimes(1)
    const chiamata = vi.mocked(o.applica!).mock.calls[0][1]
    expect(chiamata).toMatchObject({
      id: 'rosso', propostaHtml: '<html>nuova</html>', changelog: 'cambio', digest: 'digest',
      modello: 'claude-sonnet-5-5', base: 'http://localhost:3000', invito: 'invito', pin: '4242', giorno: 1,
    })
    expect(chiamata.gestisciSegnali).toBeFalsy()
    expect(o.fork).not.toHaveBeenCalled()
    expect(r.esiti).toEqual([{ ramo: 'rosso', esito: 'gen 1' }])
    expect(r.chiusa).toBe(true)
    expect(await ultimaFinestra(db)).toBe(ORA)
  })

  it('forkRichiesto: forka dopo applica, con la motivazione da motivazione.txt e il segmento', async () => {
    await traffico('rosso', 3)
    const ordine: string[] = []
    const applica = vi.fn<typeof applicaProposta>(async () => { ordine.push('applica'); return { applicata: true, generazione: 1 } })
    const fork = vi.fn<typeof forka>(async () => { ordine.push('fork'); return { nato: true, figlio: 'blu', generazione: 1 } })
    const agente = agenteFinto((lavoro) => {
      proposta(lavoro)
      scriviFile(path.join(lavoro, 'rosso'), {
        'figlio.html': '<html>figlio</html>', 'figlio-changelog.md': 'cambio figlio', 'motivazione.txt': 'I 55-64 scrivono, gli altri no.',
      })
    }, { day: 1, rami: [voce('rosso', { forkRichiesto: true, motivazioneFork: 'nel JSON', segmento: 'age_band 55-64' })], riepilogo: 'ok' })
    const r = await eseguiNotte(db, opz({ agente, applica, fork }))

    expect(ordine).toEqual(['applica', 'fork'])
    expect(fork.mock.calls[0][1]).toMatchObject({
      padre: 'rosso', figlioHtml: '<html>figlio</html>', changelog: 'cambio figlio', digest: 'digest',
      motivazione: 'I 55-64 scrivono, gli altri no.', segmento: 'age_band 55-64', giorno: 1,
      modello: 'claude-sonnet-5-5', base: 'http://localhost:3000', invito: 'invito', pin: '4242',
    })
    expect(fork.mock.calls[0][1].gestisciSegnali).toBeFalsy()
    expect(r.esiti).toEqual([{ ramo: 'rosso', esito: 'gen 1' }, { ramo: 'rosso', esito: 'fork in blu' }])
  })

  it('fork richiesto senza i file del figlio: fork annullato, forka non chiamata', async () => {
    await traffico('rosso', 3)
    const agente = agenteFinto((lavoro) => proposta(lavoro),
      { day: 1, rami: [voce('rosso', { forkRichiesto: true, segmento: 'x' })], riepilogo: 'ok' })
    const o = opz({ agente })
    const r = await eseguiNotte(db, o)
    expect(o.fork).not.toHaveBeenCalled()
    expect(r.esiti[1].ramo).toBe('rosso')
    expect(r.esiti[1].esito).toMatch(/^fork annullato: .*figlio\.html/)
  })

  it('l\'agente non scrive la proposta: salta: proposta mancante, applica non chiamata, finestra chiusa', async () => {
    await traffico('rosso', 3)
    const o = opz({ agente: agenteFinto(() => {}) })
    const r = await eseguiNotte(db, o)
    expect(o.applica).not.toHaveBeenCalled()
    expect(r.esiti).toEqual([{ ramo: 'rosso', esito: 'salta: proposta mancante' }])
    expect(await ultimaFinestra(db)).toBe(ORA)
  })

  it('l\'agente dichiara proposta: false: il ramo salta', async () => {
    await traffico('rosso', 3)
    const o = opz({ agente: agenteFinto((l) => proposta(l), { day: 1, rami: [voce('rosso', { proposta: false })], riepilogo: 'x' }) })
    const r = await eseguiNotte(db, o)
    expect(o.applica).not.toHaveBeenCalled()
    expect(r.esiti).toEqual([{ ramo: 'rosso', esito: 'salta: sopra soglia ma nessuna proposta valida' }])
  })

  it('storico: rigenerato dopo la chiusura della finestra, anche senza rami sopra soglia', async () => {
    await traffico('rosso', 2)
    const ordine: string[] = []
    const storico = vi.fn(async (d: typeof db) => {
      ordine.push(`storico (finestra chiusa: ${(await ultimaFinestra(d)) === ORA})`)
      return { rami: ['rosso'] }
    })
    const r = await eseguiNotte(db, opz({ storico }))
    expect(storico).toHaveBeenCalledTimes(1)
    expect(ordine).toEqual(['storico (finestra chiusa: true)'])
    expect(r.storico).toEqual(['rosso'])
  })

  it('storico: lo scrive davvero nella lineage, con la funzione di default', async () => {
    await traffico('rosso', 2)
    await eseguiNotte(db, opz())
    expect(fs.readFileSync(f('lineage', 'rosso', 'STORICO.md'), 'utf8')).toContain('# Storico di rosso')
    // Il ramo nasce dopo ORA (piantato in beforeEach): la genesi c'è, notti no.
    expect(JSON.parse(fs.readFileSync(f('lineage', 'rosso', 'storico.json'), 'utf8')).generazioni[0])
      .toMatchObject({ numero: 0, tipo: 'genesi' })
  })

  it('storico che fallisce: la notte resta riuscita, l\'errore va nelle note', async () => {
    await traffico('rosso', 2)
    const storico = vi.fn(async () => { throw new Error('disco pieno') })
    const r = await eseguiNotte(db, opz({ storico }))
    expect(r.chiusa).toBe(true)
    expect(r.storico).toBeNull()
    expect(r.note).toContain('storico non aggiornato: disco pieno')
  })

  it('agente che lancia: niente storico (la finestra resta aperta)', async () => {
    await traffico('rosso', 3)
    const storico = vi.fn(async () => ({ rami: [] }))
    await eseguiNotte(db, opz({ agente: vi.fn<EseguiAgente>(async () => { throw new Error('x') }), storico }))
    expect(storico).not.toHaveBeenCalled()
  })

  it('agente che lancia: esiti con l\'errore, nessuna applicazione, finestra lasciata aperta', async () => {
    await traffico('rosso', 3)
    const agente = vi.fn<EseguiAgente>(async () => { throw new Error('API 529 overloaded') })
    const o = opz({ agente })
    const prima = await ultimaFinestra(db)
    const r = await eseguiNotte(db, o)
    expect(o.applica).not.toHaveBeenCalled()
    expect(r.esiti).toEqual([{ ramo: 'rosso', esito: 'salta: digest fallito: API 529 overloaded' }])
    expect(r.chiusa).toBe(false)
    expect(await ultimaFinestra(db)).toBe(prima)
  })

  it('risposta malformata dell\'agente: trattata come un agente che lancia', async () => {
    await traffico('rosso', 3)
    const o = opz({ agente: agenteFinto((l) => proposta(l), { day: 1, rami: 'non un array' }) })
    const r = await eseguiNotte(db, o)
    expect(o.applica).not.toHaveBeenCalled()
    expect(r.esiti[0].esito).toMatch(/^salta: digest fallito: risposta dell'agente non valida/)
    expect(r.chiusa).toBe(false)
    expect(await ultimaFinestra(db)).toBe(0)
  })

  it('una voce dei rami senza i campi richiesti rende la risposta malformata', async () => {
    await traffico('rosso', 3)
    const o = opz({ agente: agenteFinto((l) => proposta(l), { day: 1, rami: [{ id: 'rosso', proposta: true }], riepilogo: 'x' }) })
    const r = await eseguiNotte(db, o)
    expect(o.applica).not.toHaveBeenCalled()
    expect(r.chiusa).toBe(false)
  })

  it('esiti di applica e forka: scartata, infrastruttura, fork annullato', async () => {
    await traffico('rosso', 3)
    const agente = agenteFinto((lavoro) => {
      proposta(lavoro)
      scriviFile(path.join(lavoro, 'rosso'), { 'figlio.html': 'f', 'figlio-changelog.md': 'c', 'motivazione.txt': 'm' })
    }, { day: 1, rami: [voce('rosso', { forkRichiesto: true, segmento: 's' })], riepilogo: 'ok' })
    const applica = vi.fn<typeof applicaProposta>(async () => ({ applicata: false, motivo: 'validatore', causa: 'proposta' }))
    const fork = vi.fn<typeof forka>(async () => ({ nato: false, motivo: 'già 4 rami' }))
    let r = await eseguiNotte(db, opz({ agente, applica, fork }))
    expect(r.esiti).toEqual([{ ramo: 'rosso', esito: 'scartata: validatore' }, { ramo: 'rosso', esito: 'fork annullato: già 4 rami' }])

    await traffico('rosso', 3, ORA + 500)
    const applica2 = vi.fn<typeof applicaProposta>(async () => ({ applicata: false, motivo: 'server giù', causa: 'infrastruttura' }))
    const fork2 = vi.fn<typeof forka>(async () => { throw new Error('boom') })
    r = await eseguiNotte(db, opz({ agente, applica: applica2, fork: fork2, ora: ORA + 1000 }))
    expect(r.esiti).toEqual([{ ramo: 'rosso', esito: 'infrastruttura: server giù' }, { ramo: 'rosso', esito: 'fork annullato: boom' }])
  })

  it('applica che lancia: esito infrastruttura e la finestra si chiude comunque', async () => {
    await traffico('rosso', 3)
    const applica = vi.fn<typeof applicaProposta>(async () => { throw new Error('disco pieno') })
    const r = await eseguiNotte(db, opz({ agente: agenteFinto((l) => proposta(l)), applica }))
    expect(r.esiti).toEqual([{ ramo: 'rosso', esito: 'infrastruttura: disco pieno' }])
    expect(r.chiusa).toBe(true)
  })

  it('ramo inattivo da 8 giorni: archiviato prima dell\'estrazione', async () => {
    await semina(db, { percorso: SEME, id: 'blu' })
    await db.execute({ sql: `UPDATE branches SET created_at = ? WHERE id = 'blu'`, args: [ORA - 8 * GIORNO_MS] })
    await traffico('rosso', 2)
    const r = await eseguiNotte(db, opz())
    expect((await getBranch(db, 'blu'))?.status).toBe('archived')
    expect(fs.existsSync(f('lineage', 'blu', 'ARCHIVIATO.md'))).toBe(true)
    expect(r.esiti).toEqual([{ ramo: 'blu', esito: 'archiviato' }, { ramo: 'rosso', esito: 'salta' }])
    const riep = JSON.parse(fs.readFileSync(f('.ciclo', `notte-${ORA}`, 'riepilogo.json'), 'utf8'))
    expect(riep.rami.map((x: { id: string }) => x.id)).toEqual(['rosso'])
    expect(fs.existsSync(f('.ciclo', `notte-${ORA}`, 'estratto-blu.json'))).toBe(false)
  })

  it('non archivia mai l\'ultimo ramo vivo', async () => {
    await db.execute({ sql: `UPDATE branches SET created_at = ? WHERE id = 'rosso'`, args: [ORA - 30 * GIORNO_MS] })
    const r = await eseguiNotte(db, opz())
    expect((await getBranch(db, 'rosso'))?.status).toBe('alive')
    expect(r.esiti).toEqual([{ ramo: 'rosso', esito: 'salta' }])
  })

  it('l\'agente scrive fuori da .ciclo/: il file torna com\'era e la notte lo riporta', async () => {
    await traffico('rosso', 3)
    const vivo = fs.readFileSync(f('rami', 'rosso', 'index.html'), 'utf8')
    const agente = agenteFinto((lavoro) => {
      fs.writeFileSync(f('rami', 'rosso', 'index.html'), 'scritto dall\'agente')
      fs.writeFileSync(f('nuovo.txt'), 'x')
      proposta(lavoro)
    })
    const r = await eseguiNotte(db, opz({ agente }))
    expect(fs.readFileSync(f('rami', 'rosso', 'index.html'), 'utf8')).toBe(vivo)
    expect(fs.existsSync(f('nuovo.txt'))).toBe(false)
    expect(r.integrita).toEqual(expect.arrayContaining(['rami/rosso/index.html', 'nuovo.txt']))
  })

  it('riconcilia all\'avvio: il DB avanti rispetto alla lineage torna indietro', async () => {
    await db.execute(`UPDATE branches SET current_generation = 1 WHERE id = 'rosso'`)
    await db.execute(`INSERT INTO generations (branch_id, number, model, created_at) VALUES ('rosso', 1, 'm', 1)`)
    const r = await eseguiNotte(db, opz())
    expect(r.riconciliazione).toEqual([{ ramo: 'rosso', azione: 'rollback', da: 1, a: 0 }])
    expect((await getBranch(db, 'rosso'))?.current_generation).toBe(0)
  })

  it('il giorno conta i giorni dalla nascita del primo ramo; opz.giorno lo sovrascrive', async () => {
    await db.execute({ sql: `UPDATE branches SET created_at = ? WHERE id = 'rosso'`, args: [ORA - 4 * GIORNO_MS - 1] })
    await traffico('rosso', 3)
    const agente = agenteFinto((l) => proposta(l))
    const r = await eseguiNotte(db, opz({ agente }))
    expect(r.giorno).toBe(5)
    expect(agente.mock.calls[0][0]).toContain('- GIORNO: 5')

    await traffico('rosso', 3, ORA + 500)
    const agente2 = agenteFinto((l) => proposta(l))
    const o = opz({ agente: agente2, giorno: 42, ora: ORA + 1000 })
    await eseguiNotte(db, o)
    expect(agente2.mock.calls[0][0]).toContain('- GIORNO: 42')
    expect(vi.mocked(o.applica!).mock.calls[0][1].giorno).toBe(42)
  })

  it('nessun ramo vivo: non fa nulla', async () => {
    await db.execute(`UPDATE branches SET status = 'archived'`)
    const o = opz()
    const r = await eseguiNotte(db, o)
    expect(r).toMatchObject({ esiti: [], finestra: null, chiusa: false })
    expect(o.agente).not.toHaveBeenCalled()
    expect(await ultimaFinestra(db)).toBe(0)
    expect(fs.existsSync(f('.ciclo'))).toBe(false)
  })

  it('la notte successiva parte dalla fine della finestra chiusa', async () => {
    await traffico('rosso', 1)
    await eseguiNotte(db, opz())
    const r = await eseguiNotte(db, opz({ ora: ORA + 5000 }))
    expect(r.finestra).toEqual({ da: ORA, a: ORA + 5000 })
  })

  describe('segreti nei file dell\'agente', () => {
    const conFork = (extra: Record<string, string> = {}, segmento = 'age_band 55-64') => agenteFinto((lavoro) => {
      proposta(lavoro)
      scriviFile(path.join(lavoro, 'rosso'), { 'figlio.html': 'f', 'figlio-changelog.md': 'c', 'motivazione.txt': 'm', ...extra })
    }, { day: 1, rami: [voce('rosso', { forkRichiesto: true, segmento })], riepilogo: `riepilogo con ${SEGRETO}` })

    for (const [file, contenuto] of [
      ['proposta.html', `<html><!-- ${SEGRETO} --></html>`], ['changelog.md', `token: ${SEGRETO}`], ['digest.md', SEGRETO],
      ['figlio.html', SEGRETO], ['figlio-changelog.md', SEGRETO], ['motivazione.txt', `x ${SEGRETO} y`],
    ] as const) {
      it(`${file} con il valore di un segreto: scartata, né applica né forka`, async () => {
        await traffico('rosso', 3)
        const o = opz({ agente: conFork({ [file]: contenuto }) })
        if (['proposta.html', 'changelog.md', 'digest.md'].includes(file)) {
          o.agente = agenteFinto((lavoro) => {
            proposta(lavoro)
            fs.writeFileSync(path.join(lavoro, 'rosso', file), contenuto)
            scriviFile(path.join(lavoro, 'rosso'), { 'figlio.html': 'f', 'figlio-changelog.md': 'c', 'motivazione.txt': 'm' })
          }, { day: 1, rami: [voce('rosso', { forkRichiesto: true, segmento: 's' })], riepilogo: 'ok' })
        }
        const r = await eseguiNotte(db, o)
        expect(o.applica).not.toHaveBeenCalled()
        expect(o.fork).not.toHaveBeenCalled()
        expect(r.esiti).toEqual([{ ramo: 'rosso', esito: 'scartata: contiene un segreto' }])
        expect(fs.existsSync(f('lineage', 'rosso', 'scartate'))).toBe(false)
        expect(JSON.stringify(r)).not.toContain(SEGRETO)
        expect(r.chiusa).toBe(true)
      })
    }

    it('il segmento del fork con un segreto: scartata', async () => {
      await traffico('rosso', 3)
      const o = opz({ agente: conFork({}, `segmento ${SEGRETO}`) })
      const r = await eseguiNotte(db, o)
      expect(o.applica).not.toHaveBeenCalled()
      expect(r.esiti).toEqual([{ ramo: 'rosso', esito: 'scartata: contiene un segreto' }])
    })

    it('il riepilogo dell\'agente esce senza il segreto', async () => {
      await traffico('rosso', 3)
      const r = await eseguiNotte(db, opz({ agente: conFork() }))
      expect(r.digest).toEqual({ riepilogo: 'riepilogo con [segreto rimosso]' })
      expect(r.esiti).toEqual([{ ramo: 'rosso', esito: 'gen 1' }, { ramo: 'rosso', esito: 'fork in blu' }])
    })

    it('valori corti e variabili senza nome da segreto non contano', async () => {
      expect(valoriSegreti(AMBIENTE)).toEqual([SEGRETO])
      expect(valoriSegreti({ API_KEY: 'corto', HOME: '/home/runner/lungo', DB_PASSWORD: '12345678', my_secret: 'abcdefgh' }))
        .toEqual(['12345678', 'abcdefgh'])
      await traffico('rosso', 3)
      // '4242' (SONDA_PIN) è sotto gli 8 caratteri; PATH non è un nome da segreto.
      const o = opz({ agente: agenteFinto((l) => scriviFile(path.join(l, 'rosso'), {
        'proposta.html': '<html>4242 /usr/bin:/bin</html>', 'changelog.md': 'c', 'digest.md': 'd',
      })) })
      const r = await eseguiNotte(db, o)
      expect(o.applica).toHaveBeenCalledTimes(1)
      expect(r.esiti).toEqual([{ ramo: 'rosso', esito: 'gen 1' }])
    })

    it('le variabili GITHUB_* non sono segreti; GITHUB_TOKEN sì (TOKEN)', async () => {
      const TOKEN_GH = 'ghs_abcdefghijklmnopqrstuvwxyz0123'
      const env = {
        GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'davide/experiment-loop', GITHUB_WORKFLOW: 'ciclo-notturno',
        GITHUB_TOKEN: TOKEN_GH,
      }
      expect(valoriSegreti(env)).toEqual([TOKEN_GH])

      await traffico('rosso', 3)
      const conLink = opz({ env, agente: agenteFinto((l) => scriviFile(path.join(l, 'rosso'), {
        'proposta.html': '<html><a href="https://github.com/davide/experiment-loop">codice</a></html>',
        'changelog.md': 'Link a https://github.com', 'digest.md': 'd',
      })) })
      let r = await eseguiNotte(db, conLink)
      expect(conLink.applica).toHaveBeenCalledTimes(1)
      expect(r.esiti).toEqual([{ ramo: 'rosso', esito: 'gen 1' }])

      await traffico('rosso', 3, ORA + 500)
      const conToken = opz({ env, ora: ORA + 1000, agente: agenteFinto((l) => scriviFile(path.join(l, 'rosso'), {
        'proposta.html': `<html><!-- ${TOKEN_GH} --></html>`, 'changelog.md': 'c', 'digest.md': 'd',
      })) })
      r = await eseguiNotte(db, conToken)
      expect(conToken.applica).not.toHaveBeenCalled()
      expect(r.esiti).toEqual([{ ramo: 'rosso', esito: 'scartata: contiene un segreto' }])
    })
  })
})

describe('avvisoDigest', () => {
  it('digest fallito: una riga ::warning:: con l\'errore', () => {
    expect(avvisoDigest({ digest: { errore: 'API 529 overloaded' } })).toBe(
      '::warning title=Ciclo notturno::Digest della notte fallito, finestra lasciata aperta: API 529 overloaded'
    )
  })

  it('codifica %, CR e LF: un errore su più righe resta un solo comando', () => {
    const r = avvisoDigest({ digest: { errore: 'riga 1\r\n::error::finto\n100%' } })
    expect(r).toBe('::warning title=Ciclo notturno::Digest della notte fallito, finestra lasciata aperta: riga 1%0D%0A::error::finto%0A100%25')
    expect(r!.split('\n')).toHaveLength(1)
  })

  it('digest riuscito o non chiamato: nessun avviso', () => {
    expect(avvisoDigest({ digest: { riepilogo: 'ok' } })).toBeNull()
    expect(avvisoDigest({ digest: null })).toBeNull()
  })
})
