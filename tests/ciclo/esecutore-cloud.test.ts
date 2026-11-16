import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'

// Gli script di shell del workflow .github/workflows/ciclo-notturno.yml, provati su repo git temporanee.
const SCRIPT_GATE = path.resolve('scripts/ciclo-gate-diff.sh')
const SCRIPT_PUBBLICA = path.resolve('scripts/ciclo-pubblica.sh')
const SCRIPT_PATCH = path.resolve('scripts/ciclo-patch.sh')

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
  return eseguiCon({}, script, cwd, ...args)
}
function eseguiCon(env: Record<string, string>, script: string, cwd: string, ...args: string[]) {
  const r = spawnSync('bash', [script, ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...env } })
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

let remoto: string
/** Remoto bare con `main` e un clone superficiale (come actions/checkout con fetch-depth 1). */
function preparaRemoto(): string {
  const origine = nuovaRepo('origine')
  remoto = path.join(tmp, 'remoto.git')
  git(tmp, 'clone', '-q', '--bare', origine, remoto)
  return clona('clone')
}
/** Checkout superficiale del remoto, come quella di ciascun job. */
function clona(nome: string): string {
  const clone = path.join(tmp, nome)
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

describe('commit e push della notte (ciclo-pubblica.sh)', () => {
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

  it('non committa se in staging c\'è qualcosa fuori da rami/ e lineage/', () => {
    const clone = preparaRemoto()
    scrivi(clone, 'rami/r/index.html', 'gen 1')
    scrivi(clone, 'lib/a.ts', 'manomesso')
    git(clone, 'add', 'lib/a.ts')
    const r = esegui(SCRIPT_PUBBLICA, clone, `file://${remoto}`, 'main')
    expect(r.codice).toBe(1)
    expect(r.err).toContain('lib/a.ts')
    expect(git(clone, 'log', '--format=%s').trim()).toBe('base')
    expect(logRemoto()).toEqual(['t|base'])
  })

  it('il token arriva a git solo come intestazione HTTP: mai in argv, URL, config o reflog', () => {
    const token = 'ghs_tokenSegretoDiProva123'
    const basic = Buffer.from(`x-access-token:${token}`).toString('base64')
    const clone = preparaRemoto()
    // Un `git` finto davanti al vero: registra argv e l'intestazione che git vede nella sua config.
    const veroGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
    const bin = path.join(tmp, 'bin')
    const registro = path.join(tmp, 'git.log')
    fs.mkdirSync(bin)
    fs.writeFileSync(path.join(bin, 'git'), [
      '#!/bin/sh',
      `printf 'ARGV %s\\n' "$*" >> '${registro}'`,
      `printf 'HDR %s\\n' "$('${veroGit}' config --get http.https://github.com/.extraheader)" >> '${registro}'`,
      `exec '${veroGit}' "$@"`,
    ].join('\n'))
    fs.chmodSync(path.join(bin, 'git'), 0o755)
    scrivi(clone, 'lineage/r/gen-1/index.html', 'gen 1')
    avanzaRemoto('README.md', 'documentazione') // forza anche il pull --rebase
    const r = eseguiCon({ CICLO_PUSH_TOKEN: token, PATH: `${bin}:${process.env.PATH}` },
      SCRIPT_PUBBLICA, clone, `file://${remoto}`, 'main')
    expect(r.codice).toBe(0)
    expect(r.out).toContain(`::add-mask::${basic}`)
    const righe = fs.readFileSync(registro, 'utf8').split('\n')
    const argv = righe.filter((l) => l.startsWith('ARGV '))
    expect(argv.some((l) => l.startsWith('ARGV push '))).toBe(true)
    expect(argv.some((l) => l.startsWith('ARGV pull --rebase'))).toBe(true)
    for (const l of argv) expect(l).not.toMatch(new RegExp(`${token}|${basic}`))
    expect(righe.filter((l) => l.startsWith('HDR ')).every((l) => l === `HDR AUTHORIZATION: basic ${basic}`)).toBe(true)
    const tutto = execFileSync('sh', ['-c', 'cat $(find .git -type f)'], { cwd: clone, encoding: 'latin1' })
    expect(tutto).not.toContain(token)
    expect(tutto).not.toContain(basic)
    expect(logRemoto()[0]).toMatch(/^github-actions\[bot\]\|ciclo notturno/)
  })
})

describe('passaggio della notte tra i job (ciclo-patch.sh)', () => {
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0x00, 0x7f, 0x10, 0x00])
  const patch = () => path.join(tmp, 'artefatto', 'rami-lineage.patch')

  it('senza modifiche non crea la patch', () => {
    const notte = preparaRemoto()
    const r = esegui(SCRIPT_PATCH, notte, 'esporta', patch())
    expect(r.codice).toBe(0)
    expect(fs.existsSync(patch())).toBe(false)
  })

  it('andata e ritorno: esporta solo rami/ e lineage/ (binari compresi), applica su una checkout pulita, poi gate e push', () => {
    const notte = preparaRemoto()
    scrivi(notte, 'rami/r/index.html', 'gen 1')
    scrivi(notte, 'rami/r2/index.html', 'fork')
    scrivi(notte, 'lineage/r/gen-1/index.html', 'gen 1')
    fs.writeFileSync(path.join(notte, 'lineage/r/gen-1/screenshot.png'), PNG)
    fs.rmSync(path.join(notte, 'lineage/r/gen-0/index.html'))
    scrivi(notte, 'lib/a.ts', 'fuori dalla patch')
    scrivi(notte, '.ciclo/notte-1/digest.md', 'ignorato')
    const indicePrima = fs.readFileSync(path.join(notte, '.git', 'index'))

    const e = esegui(SCRIPT_PATCH, notte, 'esporta', patch())
    expect(e.err).toBe('')
    expect(e.codice).toBe(0)
    expect(fs.readFileSync(path.join(notte, '.git', 'index'))).toEqual(indicePrima) // indice intatto
    const testo = fs.readFileSync(patch(), 'utf8')
    expect(testo).toContain('GIT binary patch')
    expect(testo).not.toContain('lib/a.ts')
    expect(testo).not.toContain('.ciclo')

    const pubblica = clona('pubblica')
    const a = esegui(SCRIPT_PATCH, pubblica, 'applica', patch())
    expect(a.err).toBe('')
    expect(a.codice).toBe(0)
    expect(git(pubblica, 'diff', '--cached', '--name-only').trim().split('\n').sort()).toEqual([
      'lineage/r/gen-0/index.html', 'lineage/r/gen-1/index.html', 'lineage/r/gen-1/screenshot.png',
      'rami/r/index.html', 'rami/r2/index.html',
    ])
    expect(fs.readFileSync(path.join(pubblica, 'lineage/r/gen-1/screenshot.png'))).toEqual(PNG)
    expect(fs.existsSync(path.join(pubblica, 'lineage/r/gen-0/index.html'))).toBe(false)
    expect(fs.readFileSync(path.join(pubblica, 'lib/a.ts'), 'utf8')).toBe('codice')

    expect(esegui(SCRIPT_GATE, pubblica).codice).toBe(0)
    expect(esegui(SCRIPT_PUBBLICA, pubblica, `file://${remoto}`, 'main').codice).toBe(0)
    expect(fileRemoto('rami/r2/index.html')).toBe('fork')
    const png = execFileSync('git', ['cat-file', 'blob', 'main:lineage/r/gen-1/screenshot.png'], { cwd: remoto })
    expect(png).toEqual(PNG)
    expect(fileRemoto('lib/a.ts')).toBe('codice')
  })

  it('esporta rifiuta un link simbolico sotto rami/', () => {
    const notte = preparaRemoto()
    fs.symlinkSync('../../.git/config', path.join(notte, 'rami/r/collegamento'))
    const r = esegui(SCRIPT_PATCH, notte, 'esporta', patch())
    expect(r.codice).toBe(1)
    expect(r.err).toContain('120000 rami/r/collegamento')
    expect(fs.existsSync(patch())).toBe(false)
  })

  it('applica rifiuta una patch che tocca file fuori da rami/ e lineage/', () => {
    const altra = preparaRemoto()
    scrivi(altra, 'rami/r/index.html', 'gen 1')
    scrivi(altra, 'lib/a.ts', 'manomesso')
    fs.mkdirSync(path.dirname(patch()), { recursive: true })
    fs.writeFileSync(patch(), git(altra, 'diff', '--binary', 'HEAD'))
    const pubblica = clona('pubblica')
    const r = esegui(SCRIPT_PATCH, pubblica, 'applica', patch())
    expect(r.codice).toBe(1)
    expect(r.err).toContain('lib/a.ts')
  })

  it('applica senza patch fallisce', () => {
    const pubblica = preparaRemoto()
    expect(esegui(SCRIPT_PATCH, pubblica, 'applica', patch()).codice).toBe(1)
  })
})

describe('checkout del workflow (ciclo-notturno.yml)', () => {
  const yml = fs.readFileSync(path.resolve('.github/workflows/ciclo-notturno.yml'), 'utf8')
  /** Il testo di un job, dalla sua chiave alla successiva a due spazi. */
  const job = (nome: string) => {
    const inizio = yml.indexOf(`\n  ${nome}:\n`)
    expect(inizio).toBeGreaterThan(-1)
    const resto = yml.slice(inizio + 1)
    const fine = resto.slice(1).search(/\n {2}[a-z][\w-]*:\n/)
    return fine === -1 ? resto : resto.slice(0, fine + 1)
  }
  const soloPredefinito = "github.ref == format('refs/heads/{0}', github.event.repository.default_branch)"

  it('mai github.sha: notte prende la punta del branch, pubblica lo SHA esportato da notte', () => {
    expect(yml).not.toMatch(/\$\{\{[^}]*github\.sha/)
    const notte = job('notte')
    expect(notte).toContain('ref: ${{ github.ref }}')
    expect(notte).toContain('sha: ${{ steps.commit.outputs.sha }}')
    expect(notte).toMatch(/id: commit\n\s+run: \|\n\s+sha="\$\(git rev-parse HEAD\)"/)
    const pubblica = job('pubblica')
    expect(pubblica).toContain('ref: ${{ needs.notte.outputs.sha }}')
    expect(pubblica).toContain('SHA_NOTTE: ${{ needs.notte.outputs.sha }}')
  })

  it('entrambi i job solo sul branch predefinito, credenziali mai persistite', () => {
    expect(yml).not.toContain('ref_type')
    for (const nome of ['notte', 'pubblica']) {
      const testo = job(nome)
      expect(testo).toContain(soloPredefinito)
      expect(testo).toContain('persist-credentials: false')
    }
  })

  it('nessuna espressione ${{ }} dentro i blocchi run', () => {
    const righe = yml.split('\n')
    let rientro: number | null = null
    for (const riga of righe) {
      const m = /^(\s*)(-\s+)?run: (.*)$/.exec(riga)
      if (m) {
        expect(m[3]).not.toContain('${{')
        rientro = m[1].length + (m[2]?.length ?? 0)
        continue
      }
      if (rientro !== null && riga.trim() !== '' && riga.search(/\S/) <= rientro) rientro = null
      if (rientro !== null) expect(riga).not.toContain('${{')
    }
  })
})
