import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'

// Gli script di shell del workflow .github/workflows/ciclo-notturno.yml, provati su repo git temporanee.
const SCRIPT_GATE = path.resolve('scripts/ciclo-gate-diff.sh')
const SCRIPT_PUBBLICA = path.resolve('scripts/ciclo-pubblica.sh')

let tmp: string
const IDENTITA = ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false']

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', [...IDENTITA, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}
function scrivi(repo: string, rel: string, testo: string) {
  fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true })
  fs.writeFileSync(path.join(repo, rel), testo)
}
function esegui(script: string, cwd: string, ...args: string[]) {
  const r = spawnSync('bash', [script, ...args], { cwd, encoding: 'utf8' })
  return { codice: r.status, out: r.stdout, err: r.stderr }
}
/** Repo con un commit iniziale: un ramo vivo, la sua lineage e un po' di codice del kernel. */
function nuovaRepo(nome: string): string {
  const repo = path.join(tmp, nome)
  fs.mkdirSync(repo)
  git(repo, 'init', '-q', '-b', 'main')
  scrivi(repo, 'rami/r/index.html', 'gen 0')
  scrivi(repo, 'lineage/r/gen-0/index.html', 'gen 0')
  scrivi(repo, 'lib/a.ts', 'codice')
  scrivi(repo, '.gitignore', '.ciclo/\n.env\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '--no-verify', '-m', 'base')
  return repo
}

beforeEach(() => { tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'esecutore-cloud-'))) })
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

describe('gate del diff dopo la notte (ciclo-gate-diff.sh)', () => {
  it('senza modifiche passa', () => {
    const repo = nuovaRepo('r')
    const r = esegui(SCRIPT_GATE, repo)
    expect(r.codice).toBe(0)
    expect(r.out).toMatch(/nessuna modifica/i)
  })

  it('passa con modifiche, file nuovi e cancellazioni solo sotto rami/ e lineage/; ignora i file ignorati', () => {
    const repo = nuovaRepo('r')
    scrivi(repo, 'rami/r/index.html', 'gen 1')
    scrivi(repo, 'lineage/r/gen-1/index.html', 'gen 1')
    scrivi(repo, 'lineage/r/gen-1/screenshot con spazio.png', 'png')
    scrivi(repo, 'rami/r2/index.html', 'fork')
    fs.rmSync(path.join(repo, 'lineage/r/gen-0/index.html'))
    scrivi(repo, '.ciclo/notte-1/digest.md', 'ignorato')
    scrivi(repo, '.env', 'SEGRETO=1')
    const r = esegui(SCRIPT_GATE, repo)
    expect(r.err).toBe('')
    expect(r.codice).toBe(0)
    expect(r.out).toMatch(/5 percorsi/)
  })

  it('fallisce ed elenca i percorsi fuori da rami/ e lineage/ (modificati, nuovi, in staging, rinominati)', () => {
    const repo = nuovaRepo('r')
    scrivi(repo, 'rami/r/index.html', 'gen 1')
    scrivi(repo, 'lib/a.ts', 'manomesso')
    scrivi(repo, 'ramini/x.txt', 'prefisso simile ma fuori')
    scrivi(repo, 'nuovo/annidato/file.txt', 'nuovo')
    git(repo, 'mv', 'lineage/r/gen-0/index.html', 'fuori.html')
    const r = esegui(SCRIPT_GATE, repo)
    expect(r.codice).toBe(1)
    for (const p of ['lib/a.ts', 'ramini/x.txt', 'nuovo/annidato/file.txt', 'fuori.html']) expect(r.err).toContain(p)
    expect(r.err).not.toContain('rami/r/index.html')
  })

  it('fallisce se una rinomina porta un file da fuori dentro rami/', () => {
    const repo = nuovaRepo('r')
    git(repo, 'mv', 'lib/a.ts', 'rami/r/a.ts')
    const r = esegui(SCRIPT_GATE, repo)
    expect(r.codice).toBe(1)
    expect(r.err).toContain('lib/a.ts')
  })

  it('fuori da una repo git esce con 2', () => {
    const r = esegui(SCRIPT_GATE, tmp, path.join(tmp, 'non-esiste'))
    expect(r.codice).toBe(2)
  })
})

describe('commit e push della notte (ciclo-pubblica.sh)', () => {
  let remoto: string
  /** Remoto bare con `main` e un clone superficiale (come actions/checkout con fetch-depth 1). */
  function preparaRemoto(): string {
    const origine = nuovaRepo('origine')
    remoto = path.join(tmp, 'remoto.git')
    git(tmp, 'clone', '-q', '--bare', origine, remoto)
    const clone = path.join(tmp, 'clone')
    git(tmp, 'clone', '-q', '--depth', '1', `file://${remoto}`, clone)
    return clone
  }
  /** Un altro sviluppatore spinge un commit su main mentre la notte gira. */
  function avanzaRemoto(rel: string, testo: string) {
    const altro = path.join(tmp, `altro-${Math.random().toString(36).slice(2)}`)
    git(tmp, 'clone', '-q', remoto, altro)
    scrivi(altro, rel, testo)
    git(altro, 'add', '-A')
    git(altro, 'commit', '-q', '--no-verify', '-m', `altro: ${rel}`)
    git(altro, 'push', '-q', 'origin', 'HEAD:main')
  }
  const logRemoto = () => git(remoto, 'log', '--format=%an|%s', 'main').trim().split('\n')
  const fileRemoto = (rel: string) => git(remoto, 'show', `main:${rel}`)

  it('senza modifiche in rami/ e lineage/ non committa e non spinge', () => {
    const clone = preparaRemoto()
    const r = esegui(SCRIPT_PUBBLICA, clone, `file://${remoto}`, 'main')
    expect(r.codice).toBe(0)
    expect(r.out).toMatch(/niente da pubblicare/i)
    expect(logRemoto()).toEqual(['t|base'])
    expect(git(clone, 'log', '--format=%s').trim()).toBe('base')
  })

  it('committa come github-actions[bot] solo rami/ e lineage/ e spinge', () => {
    const clone = preparaRemoto()
    scrivi(clone, 'rami/r/index.html', 'gen 1')
    scrivi(clone, 'lineage/r/gen-1/index.html', 'gen 1')
    fs.rmSync(path.join(clone, 'lib/a.ts')) // non deve finire nel commit
    const r = esegui(SCRIPT_PUBBLICA, clone, `file://${remoto}`, 'main')
    expect(r.codice).toBe(0)
    const [ultimo] = logRemoto()
    expect(ultimo).toMatch(/^github-actions\[bot\]\|ciclo notturno \d{4}-\d{2}-\d{2}$/)
    expect(fileRemoto('rami/r/index.html')).toBe('gen 1')
    expect(fileRemoto('lineage/r/gen-1/index.html')).toBe('gen 1')
    expect(fileRemoto('lib/a.ts')).toBe('codice')
  })

  it('funziona anche se la cartella lineage/ non esiste (cambia solo rami/)', () => {
    const clone = preparaRemoto()
    git(clone, 'rm', '-rq', 'lineage')
    git(clone, 'commit', '-q', '--no-verify', '-m', 'senza lineage')
    scrivi(clone, 'rami/r/index.html', 'gen 1')
    const r = esegui(SCRIPT_PUBBLICA, clone, `file://${remoto}`, 'main')
    expect(r.err).not.toMatch(/fatal/)
    expect(r.codice).toBe(0)
    expect(fileRemoto('rami/r/index.html')).toBe('gen 1')
  })

  it('push rifiutato perché il remoto è avanzato: un pull --rebase e il nuovo push riesce', () => {
    const clone = preparaRemoto()
    scrivi(clone, 'lineage/r/gen-1/index.html', 'gen 1')
    avanzaRemoto('README.md', 'documentazione')
    const r = esegui(SCRIPT_PUBBLICA, clone, `file://${remoto}`, 'main')
    expect(r.codice).toBe(0)
    expect(r.err).toMatch(/rebase/i)
    const log = logRemoto()
    expect(log[0]).toMatch(/^github-actions\[bot\]\|ciclo notturno/)
    expect(log[1]).toBe('t|altro: README.md')
    expect(fileRemoto('README.md')).toBe('documentazione')
  })

  it('rebase in conflitto: annulla il rebase, fallisce e non spinge nulla', () => {
    const clone = preparaRemoto()
    scrivi(clone, 'rami/r/index.html', 'gen 1 della notte')
    avanzaRemoto('rami/r/index.html', 'gen 1 di qualcun altro')
    const r = esegui(SCRIPT_PUBBLICA, clone, `file://${remoto}`, 'main')
    expect(r.codice).not.toBe(0)
    expect(fileRemoto('rami/r/index.html')).toBe('gen 1 di qualcun altro')
    expect(fs.existsSync(path.join(clone, '.git', 'rebase-merge'))).toBe(false)
    expect(fs.existsSync(path.join(clone, '.git', 'rebase-apply'))).toBe(false)
  })

  it('un solo nuovo tentativo: se anche il secondo push è rifiutato, fallisce', () => {
    const clone = preparaRemoto()
    const tentativi = path.join(tmp, 'tentativi.txt')
    const hook = path.join(remoto, 'hooks', 'pre-receive')
    fs.writeFileSync(hook, `#!/bin/sh\necho x >> '${tentativi}'\necho rifiutato >&2\nexit 1\n`)
    fs.chmodSync(hook, 0o755)
    scrivi(clone, 'rami/r/index.html', 'gen 1')
    const r = esegui(SCRIPT_PUBBLICA, clone, `file://${remoto}`, 'main')
    expect(r.codice).not.toBe(0)
    expect(fs.readFileSync(tentativi, 'utf8').trim().split('\n')).toHaveLength(2)
    expect(logRemoto()).toEqual(['t|base'])
  })

  it('senza argomenti esce con errore d\'uso', () => {
    const clone = preparaRemoto()
    const r = esegui(SCRIPT_PUBBLICA, clone)
    expect(r.codice).toBe(2)
    expect(r.err).toMatch(/Uso/)
  })
})
