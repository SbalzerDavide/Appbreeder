import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createClient } from '@libsql/client'
import {
  attivo, elencoEsperimenti, nessunEsperimento, nuovoEsperimento, usaEsperimento,
} from '@/lib/ciclo/esperimenti'

const SEME = path.resolve('semi/esempio')
let tmp: string
let dir: string
let envFile: string

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'esperimenti-cmd-')))
  dir = path.join(tmp, 'repo-esperimenti')
  fs.mkdirSync(dir)
  execFileSync('git', ['init', '-q'], { cwd: dir })
  envFile = path.join(tmp, '.env')
})
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

const env = (extra: Record<string, string> = {}) => ({ ESPERIMENTI_DIR: dir, ...extra })

async function rami(radice: string) {
  const db = createClient({ url: 'file:' + path.join(radice, 'kernel.db') })
  try {
    return (await db.execute('SELECT id, status, current_generation FROM branches')).rows.map((r) => String(r.id))
  } finally {
    db.close()
  }
}

describe('nuovo', () => {
  it('crea la cartella, la configurazione e pianta il seme nel DB dell\'esperimento', async () => {
    const r = await nuovoEsperimento({ nome: 'tavolo', seme: SEME, segmenti: 'sex', env: env(), oggi: '2026-12-21' })
    const radice = path.join(dir, 'tavolo')
    expect(r.radice).toBe(radice)
    expect(JSON.parse(fs.readFileSync(path.join(radice, 'esperimento.json'), 'utf8'))).toEqual({
      nome: 'tavolo', creato: '2026-12-21', seme: SEME, segmentiFork: 'sex',
    })
    expect(fs.readFileSync(path.join(radice, '.gitignore'), 'utf8')).toMatch(/kernel\.db\*[\s\S]*sim\//)
    expect(fs.existsSync(path.join(radice, 'sim', 'profiles'))).toBe(true)
    expect(fs.existsSync(path.join(radice, 'rami', r.ramo, 'index.html'))).toBe(true)
    expect(fs.existsSync(path.join(radice, 'lineage', r.ramo, 'gen-0', 'index.html'))).toBe(true)
    expect(await rami(radice)).toEqual([r.ramo])
  })

  it('ignora DB e cartelle del .env: scrive solo nell\'esperimento nuovo', async () => {
    const r = await nuovoEsperimento({
      nome: 'tavolo', seme: SEME, id: 'primo',
      env: env({ TURSO_KERNEL_URL: 'file:' + path.join(tmp, 'altro.db'), RAMI_DIR: path.join(tmp, 'rami') }),
    })
    expect(r.ramo).toBe('primo')
    expect(fs.existsSync(path.join(tmp, 'altro.db'))).toBe(false)
    expect(fs.existsSync(path.join(tmp, 'rami'))).toBe(false)
  })

  it('un seme dentro la repo esperimenti è registrato con un percorso relativo', async () => {
    fs.cpSync(SEME, path.join(dir, 'semi', 'esempio'), { recursive: true })
    await nuovoEsperimento({ nome: 'tavolo', seme: path.join(dir, 'semi', 'esempio'), env: env() })
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'tavolo', 'esperimento.json'), 'utf8')).seme).toBe('semi/esempio')
  })

  it('rifiuta un nome non valido, caratteristiche sconosciute o un esperimento che esiste già', async () => {
    await expect(nuovoEsperimento({ nome: 'Tavolo', seme: SEME, env: env() })).rejects.toThrow(/nome non valido/)
    await expect(nuovoEsperimento({ nome: 'tavolo', seme: SEME, segmenti: 'eta', env: env() })).rejects.toThrow(/eta/)
    await nuovoEsperimento({ nome: 'tavolo', seme: SEME, env: env() })
    await expect(nuovoEsperimento({ nome: 'tavolo', seme: SEME, env: env() })).rejects.toThrow(/esiste già/)
  })

  it('fuori da una repo git si rifiuta senza creare nulla', async () => {
    const fuori = path.join(tmp, 'non-git')
    await expect(nuovoEsperimento({ nome: 'tavolo', seme: SEME, env: { ESPERIMENTI_DIR: fuori } })).rejects.toThrow(/git init/)
    expect(fs.existsSync(path.join(fuori, 'tavolo'))).toBe(false)
  })

  it('un seme non valido non lascia la cartella a metà', async () => {
    const rotto = path.join(tmp, 'rotto')
    fs.mkdirSync(rotto)
    fs.writeFileSync(path.join(rotto, 'index.html'), '<html>niente dichiarazione</html>')
    await expect(nuovoEsperimento({ nome: 'tavolo', seme: rotto, env: env() })).rejects.toThrow()
    expect(fs.existsSync(path.join(dir, 'tavolo'))).toBe(false)
  })
})

describe('usa e nessuno', () => {
  it('scrive ESPERIMENTO nel .env, sostituendo il valore precedente', async () => {
    await nuovoEsperimento({ nome: 'tavolo', seme: SEME, env: env() })
    await nuovoEsperimento({ nome: 'catena', seme: SEME, env: env() })
    fs.writeFileSync(envFile, 'INVITE_CODE=x\nESPERIMENTO=catena\n')
    usaEsperimento('tavolo', { envFile, env: env() })
    expect(fs.readFileSync(envFile, 'utf8')).toBe('INVITE_CODE=x\nESPERIMENTO=tavolo\n')
    nessunEsperimento({ envFile })
    expect(fs.readFileSync(envFile, 'utf8')).toBe('INVITE_CODE=x\n')
  })

  it('aggiunge la riga se manca, e crea il .env se non c\'è', async () => {
    await nuovoEsperimento({ nome: 'tavolo', seme: SEME, env: env() })
    usaEsperimento('tavolo', { envFile, env: env() })
    expect(fs.readFileSync(envFile, 'utf8')).toBe('ESPERIMENTO=tavolo\n')
    fs.writeFileSync(envFile, 'INVITE_CODE=x')
    usaEsperimento('tavolo', { envFile, env: env() })
    expect(fs.readFileSync(envFile, 'utf8')).toBe('INVITE_CODE=x\nESPERIMENTO=tavolo\n')
  })

  it('con variabili in conflitto le elenca e non cambia nulla', async () => {
    await nuovoEsperimento({ nome: 'tavolo', seme: SEME, env: env() })
    fs.writeFileSync(envFile, 'TURSO_KERNEL_URL=file:./local.db\n')
    expect(() => usaEsperimento('tavolo', {
      envFile, env: env({ TURSO_KERNEL_URL: 'file:./local.db', CICLO_SEGMENTI_FORK: 'sex' }),
    })).toThrow(/TURSO_KERNEL_URL, CICLO_SEGMENTI_FORK/)
    expect(fs.readFileSync(envFile, 'utf8')).toBe('TURSO_KERNEL_URL=file:./local.db\n')
  })

  it('un esperimento che non esiste è un errore', () => {
    expect(() => usaEsperimento('manca', { envFile, env: env() })).toThrow(/non esiste/)
    expect(fs.existsSync(envFile)).toBe(false)
  })
})

describe('elenco e attivo', () => {
  it('elenca gli esperimenti con giorno virtuale, rami vivi e generazioni', async () => {
    const t = await nuovoEsperimento({ nome: 'tavolo', seme: SEME, segmenti: 'sex', id: 'a', env: env() })
    await nuovoEsperimento({ nome: 'catena', seme: SEME, env: env() })
    fs.writeFileSync(path.join(t.radice, 'sim', 'state.json'), JSON.stringify({ day: 12, branchLastActive: {} }))
    fs.mkdirSync(path.join(dir, 'semi')) // non è un esperimento: niente esperimento.json
    const l = await elencoEsperimenti(env({ ESPERIMENTO: 'tavolo' }))
    expect(l.map((e) => e.nome)).toEqual(['catena', 'tavolo'])
    const tavolo = l.find((e) => e.nome === 'tavolo')!
    expect(tavolo).toMatchObject({ attivo: true, giorno: 12, segmentiFork: 'sex', vivi: ['a'], rami: 1, generazioni: 0 })
    expect(l.find((e) => e.nome === 'catena')).toMatchObject({ attivo: false, giorno: 0, segmentiFork: '' })
  })

  it('attivo: i percorsi dell\'esperimento, o quelli di sempre senza', async () => {
    const t = await nuovoEsperimento({ nome: 'tavolo', seme: SEME, segmenti: 'sex', env: env() })
    expect(attivo(env({ ESPERIMENTO: 'tavolo' }))).toEqual({
      esperimento: 'tavolo',
      radice: t.radice,
      db: 'file:' + path.join(t.radice, 'kernel.db'),
      rami: path.join(t.radice, 'rami'),
      lineage: path.join(t.radice, 'lineage'),
      sim: path.join(t.radice, 'sim'),
      lavoro: '.ciclo/tavolo',
      segmentiFork: ['sex'],
    })
    const senza = attivo({ TURSO_KERNEL_URL: 'file:./x.db' })
    expect(senza).toMatchObject({
      esperimento: null, radice: null, db: 'file:./x.db', sim: path.resolve('.sim-utenti'), lavoro: '.ciclo',
    })
    expect(senza.rami).toBe(path.resolve('rami'))
  })
})
