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
