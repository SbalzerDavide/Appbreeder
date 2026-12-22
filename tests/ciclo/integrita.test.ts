import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { istantanea, verifica } from '@/lib/ciclo/integrita'

let repo: string
const f = (...p: string[]) => path.join(repo, ...p)
function scrivi(rel: string, testo: string) {
  fs.mkdirSync(path.dirname(f(rel)), { recursive: true })
  fs.writeFileSync(f(rel), testo)
}
function leggi(rel: string): string {
  return fs.readFileSync(f(rel), 'utf8')
}
function git(...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  })
}

beforeEach(() => {
  repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'integrita-')))
  git('init', '-q')
  scrivi('rami/r/index.html', 'gen 0')
  scrivi('engine/prompt/digest.md', 'prompt')
  scrivi('lib/a.ts', 'codice')
  scrivi('.gitignore', '.env\n')
  git('add', '-A')
  git('commit', '-q', '--no-verify', '-m', 'base')
  // Lavoro non committato delle notti precedenti: evoluzione legittima, non va toccata.
  scrivi('rami/r/index.html', 'gen 1')
  scrivi('lineage/r/gen-1/index.html', 'gen 1')
  git('add', 'lib/a.ts') // staging dello sviluppatore (invariato)
})
afterEach(() => fs.rmSync(repo, { recursive: true, force: true }))

describe('integrità del progetto durante il digest', () => {
  it('senza cambi fuori da .ciclo/ non tocca nulla', () => {
    const { albero } = istantanea(repo)
    scrivi('.ciclo/giorno-1/r/proposta.html', 'proposta')
    expect(verifica(repo, albero)).toEqual({ integrita: [], ripristinati: [], rimossi: [] })
    expect(leggi('.ciclo/giorno-1/r/proposta.html')).toBe('proposta')
    expect(leggi('rami/r/index.html')).toBe('gen 1')
  })

  it('rimette com\'era nella fotografia (non come in HEAD) e rimuove i file nuovi', () => {
    const statoPrima = git('status', '--porcelain')
    const { albero } = istantanea(repo)
    expect(git('status', '--porcelain')).toBe(statoPrima) // l'indice vero non cambia

    // L'agente sconfina: modifica il file vivo, la lineage e il prompt, crea e cancella file.
    scrivi('rami/r/index.html', 'scritto dall\'agente')
    scrivi('lineage/r/gen-1/index.html', 'storia riscritta')
    scrivi('engine/prompt/digest.md', 'prompt cambiato')
    scrivi('engine/nuovo/file.md', 'nuovo')
    fs.rmSync(f('lib/a.ts'))
    scrivi('.ciclo/giorno-1/r/proposta.html', 'proposta')
    scrivi('.env', 'segreto') // ignorato da git: fuori dal controllo

    const esito = verifica(repo, albero)
    expect(esito.integrita.sort()).toEqual([
      'engine/nuovo/file.md', 'engine/prompt/digest.md', 'lib/a.ts', 'lineage/r/gen-1/index.html', 'rami/r/index.html',
    ])
    expect(esito.rimossi).toEqual(['engine/nuovo/file.md'])
    expect(leggi('rami/r/index.html')).toBe('gen 1')
    expect(leggi('lineage/r/gen-1/index.html')).toBe('gen 1')
    expect(leggi('engine/prompt/digest.md')).toBe('prompt')
    expect(leggi('lib/a.ts')).toBe('codice')
    expect(fs.existsSync(f('engine/nuovo'))).toBe(false)
    expect(leggi('.ciclo/giorno-1/r/proposta.html')).toBe('proposta')
    expect(leggi('.env')).toBe('segreto')
    expect(git('status', '--porcelain', '--', '.', ':(exclude).ciclo')).toBe(statoPrima)
    // Una seconda verifica trova tutto in ordine.
    expect(verifica(repo, albero).integrita).toEqual([])
  })
})

describe('integrità con .ciclo/ ignorata da git (come nella repo vera)', () => {
  it('fotografa e verifica anche quando .ciclo/ esiste già', () => {
    scrivi('.gitignore', '.env\n/.ciclo/\n')
    scrivi('.ciclo/giorno-1/riepilogo.json', '{}') // l'estrazione scrive prima della fotografia
    const prima = istantanea(repo)
    scrivi('.ciclo/giorno-1/r/proposta.html', 'proposta')
    scrivi('engine/prompt/digest.md', 'prompt cambiato')
    expect(verifica(repo, prima).ripristinati).toEqual(['engine/prompt/digest.md'])
    expect(leggi('engine/prompt/digest.md')).toBe('prompt')
    expect(leggi('.ciclo/giorno-1/r/proposta.html')).toBe('proposta')
  })
})

describe('integrità con un esperimento attivo', () => {
  let esp: string
  const fe = (...p: string[]) => path.join(esp, ...p)
  function gitEsp(...args: string[]): string {
    return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
      cwd: esp, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    })
  }
  function creaEsperimento(base: string) {
    fs.mkdirSync(path.join(base, 'tavolo', 'rami', 'r'), { recursive: true })
    fs.writeFileSync(path.join(base, 'tavolo', 'esperimento.json'), '{"nome":"tavolo"}')
    fs.writeFileSync(path.join(base, 'tavolo', '.gitignore'), 'kernel.db*\nsim/\n')
    fs.writeFileSync(path.join(base, 'tavolo', 'rami', 'r', 'index.html'), 'gen 3')
  }

  beforeEach(() => {
    esp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'esperimenti-')))
  })
  afterEach(() => fs.rmSync(esp, { recursive: true, force: true }))

  it('in un\'altra repo: fotografa anche quella e la rimette a posto', () => {
    gitEsp('init', '-q')
    creaEsperimento(esp)
    const env = { ESPERIMENTO: 'tavolo', ESPERIMENTI_DIR: esp }
    const prima = istantanea(repo, undefined, env)
    expect(prima.esperimenti).toMatch(/^[0-9a-f]{40,64}$/)

    fs.writeFileSync(fe('tavolo', 'rami', 'r', 'index.html'), 'scritto dall\'agente')
    fs.writeFileSync(fe('tavolo', 'nuovo.md'), 'nuovo')
    fs.mkdirSync(fe('tavolo', 'sim'))
    fs.writeFileSync(fe('tavolo', 'sim', 'state.json'), '{}') // ignorato: fuori dal controllo
    scrivi('engine/prompt/digest.md', 'prompt cambiato')

    const esito = verifica(repo, prima, undefined, env)
    const rel = (p: string) => fe(p)
    expect(esito.integrita.sort()).toEqual(
      ['engine/prompt/digest.md', rel('tavolo/nuovo.md'), rel('tavolo/rami/r/index.html')].sort(),
    )
    expect(esito.rimossi).toEqual([rel('tavolo/nuovo.md')])
    expect(fs.readFileSync(fe('tavolo', 'rami', 'r', 'index.html'), 'utf8')).toBe('gen 3')
    expect(fs.existsSync(fe('tavolo', 'nuovo.md'))).toBe(false)
    expect(fs.existsSync(fe('tavolo', 'sim', 'state.json'))).toBe(true)
    expect(leggi('engine/prompt/digest.md')).toBe('prompt')
  })

  it('senza la fotografia della repo esperimenti la verifica si rifiuta', () => {
    gitEsp('init', '-q')
    creaEsperimento(esp)
    const env = { ESPERIMENTO: 'tavolo', ESPERIMENTI_DIR: esp }
    const { albero } = istantanea(repo, undefined, env)
    expect(() => verifica(repo, albero, undefined, env)).toThrow(/repo degli esperimenti/)
  })

  it('un esperimento fuori da una repo git non si può verificare', () => {
    creaEsperimento(esp)
    expect(() => istantanea(repo, undefined, { ESPERIMENTO: 'tavolo', ESPERIMENTI_DIR: esp })).toThrow(/git init/)
  })

  it('dentro la repo dell\'engine basta la fotografia dell\'engine', () => {
    creaEsperimento(f('esperimenti'))
    const env = { ESPERIMENTO: 'tavolo', ESPERIMENTI_DIR: f('esperimenti') }
    const prima = istantanea(repo, undefined, env)
    expect(prima.esperimenti).toBeUndefined()
    scrivi('esperimenti/tavolo/rami/r/index.html', 'scritto dall\'agente')
    expect(verifica(repo, prima, undefined, env).ripristinati).toEqual(['esperimenti/tavolo/rami/r/index.html'])
    expect(leggi('esperimenti/tavolo/rami/r/index.html')).toBe('gen 3')
  })

  it('un esperimento in una cartella ignorata da git non si può verificare', () => {
    scrivi('.gitignore', '.env\nesperimenti/\n')
    creaEsperimento(f('esperimenti'))
    expect(() => istantanea(repo, undefined, { ESPERIMENTO: 'tavolo', ESPERIMENTI_DIR: f('esperimenti') }))
      .toThrow(/ignorat/)
  })
})
