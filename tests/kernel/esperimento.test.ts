import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { dirLavoro, esperimentoAttivo, scriviConfig } from '@/lib/kernel/esperimento'
import { dirLineage, dirRami } from '@/lib/kernel/semi/percorsi'
import { createKernelClient } from '@/lib/kernel/db'
import { segmentiFork } from '@/lib/ciclo/segmenti'

let tmp: string

function crea(nome: string, segmentiFork = ''): string {
  const radice = path.join(tmp, nome)
  fs.mkdirSync(radice, { recursive: true })
  scriviConfig(radice, { nome, creato: '2026-12-21', seme: 'semi/x', segmentiFork })
  return radice
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'esperimenti-'))
})
afterEach(() => {
  vi.unstubAllEnvs()
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('esperimentoAttivo', () => {
  it('senza ESPERIMENTO (assente, vuota o di soli spazi) non c\'è esperimento', () => {
    expect(esperimentoAttivo({})).toBeNull()
    expect(esperimentoAttivo({ ESPERIMENTO: '' })).toBeNull()
    expect(esperimentoAttivo({ ESPERIMENTO: '  ', TURSO_KERNEL_URL: 'file:x.db' })).toBeNull()
  })

  it('trova la cartella in ESPERIMENTI_DIR e ne legge la configurazione', () => {
    const radice = crea('tavolo', 'sex')
    const e = esperimentoAttivo({ ESPERIMENTO: 'tavolo', ESPERIMENTI_DIR: tmp })
    expect(e).toEqual({
      nome: 'tavolo',
      radice,
      config: { nome: 'tavolo', creato: '2026-12-21', seme: 'semi/x', segmentiFork: 'sex' },
    })
  })

  it('ESPERIMENTI_DIR di default è ./esperimenti, risolta dalla cartella corrente', () => {
    const cwd = process.cwd()
    try {
      process.chdir(tmp)
      const radice = path.join(tmp, 'esperimenti', 'catena')
      fs.mkdirSync(radice, { recursive: true })
      scriviConfig(radice, { nome: 'catena', creato: '2026-12-21', seme: null, segmentiFork: '' })
      const e = esperimentoAttivo({ ESPERIMENTO: 'catena' })
      expect(e?.radice).toBe(path.join(fs.realpathSync(tmp), 'esperimenti', 'catena'))
    } finally {
      process.chdir(cwd)
    }
  })

  it('un nome non valido o riservato è un errore', () => {
    for (const nome of ['Tavolo', '../fuori', 'a/b', '-x', 'semi', 'x'.repeat(33)]) {
      expect(() => esperimentoAttivo({ ESPERIMENTO: nome, ESPERIMENTI_DIR: tmp }), nome).toThrow(/ESPERIMENTO/)
    }
  })

  it('le variabili che l\'esperimento decide da sé non possono essere impostate', () => {
    crea('tavolo')
    for (const v of ['TURSO_KERNEL_URL', 'RAMI_DIR', 'LINEAGE_DIR', 'CICLO_SEGMENTI_FORK']) {
      expect(() => esperimentoAttivo({ ESPERIMENTO: 'tavolo', ESPERIMENTI_DIR: tmp, [v]: 'qualcosa' }), v)
        .toThrow(new RegExp(v))
    }
    // Vuote vanno bene; TURSO_KERNEL_TOKEN viene ignorata.
    expect(esperimentoAttivo({
      ESPERIMENTO: 'tavolo', ESPERIMENTI_DIR: tmp, TURSO_KERNEL_URL: '', RAMI_DIR: ' ', TURSO_KERNEL_TOKEN: 't',
    })?.nome).toBe('tavolo')
  })

  it('un esperimento che non esiste è un errore che dice come crearlo', () => {
    expect(() => esperimentoAttivo({ ESPERIMENTO: 'manca', ESPERIMENTI_DIR: tmp }))
      .toThrow(/npm run esperimento -- nuovo manca/)
  })

  it('un esperimento.json rotto è un errore', () => {
    fs.mkdirSync(path.join(tmp, 'rotto'))
    fs.writeFileSync(path.join(tmp, 'rotto', 'esperimento.json'), '{ non json')
    expect(() => esperimentoAttivo({ ESPERIMENTO: 'rotto', ESPERIMENTI_DIR: tmp })).toThrow(/esperimento\.json/)
  })
})

describe('con un esperimento attivo', () => {
  it('rami, lineage e cartella di lavoro sono quelli dell\'esperimento', () => {
    const radice = crea('tavolo')
    vi.stubEnv('ESPERIMENTO', 'tavolo')
    vi.stubEnv('ESPERIMENTI_DIR', tmp)
    expect(dirRami()).toBe(path.join(radice, 'rami'))
    expect(dirLineage()).toBe(path.join(radice, 'lineage'))
    expect(dirLavoro()).toBe('.ciclo/tavolo')
  })

  it('senza esperimento restano RAMI_DIR, LINEAGE_DIR e .ciclo', () => {
    vi.stubEnv('ESPERIMENTO', '')
    vi.stubEnv('RAMI_DIR', path.join(tmp, 'r'))
    expect(dirRami()).toBe(path.join(tmp, 'r'))
    expect(dirLavoro()).toBe('.ciclo')
  })

  it('il DB è il kernel.db dell\'esperimento', async () => {
    const radice = crea('tavolo')
    vi.stubEnv('ESPERIMENTO', 'tavolo')
    vi.stubEnv('ESPERIMENTI_DIR', tmp)
    vi.stubEnv('TURSO_KERNEL_URL', '')
    const db = createKernelClient()
    await db.execute('CREATE TABLE prova (x INTEGER)')
    db.close()
    expect(fs.existsSync(path.join(radice, 'kernel.db'))).toBe(true)
  })

  it('le caratteristiche del fork sono quelle di esperimento.json', () => {
    crea('tavolo', 'education')
    crea('spento', 'nessuno')
    crea('tutte', '')
    crea('sbagliato', 'eta')
    expect(segmentiFork({ ESPERIMENTO: 'tavolo', ESPERIMENTI_DIR: tmp })).toEqual(['education'])
    expect(segmentiFork({ ESPERIMENTO: 'spento', ESPERIMENTI_DIR: tmp })).toEqual([])
    expect(segmentiFork({ ESPERIMENTO: 'tutte', ESPERIMENTI_DIR: tmp })).toHaveLength(4)
    expect(() => segmentiFork({ ESPERIMENTO: 'sbagliato', ESPERIMENTI_DIR: tmp })).toThrow(/esperimento\.json.*eta/)
  })
})
