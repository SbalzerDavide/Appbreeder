import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ambienteAgente, budgetUsd, esitoValidaSeme, permesso, STRUMENTO_GUARDA, STRUMENTO_RISPOSTA, STRUMENTO_VALIDA } from '@/lib/ciclo/agente-sdk'

// Solo le regole pure dell'agente cloud: la sessione SDK vera non gira nei test (niente rete).

const CWD = '/progetto'

describe('permesso', () => {
  const ok = (nome: string, input: Record<string, unknown>) => permesso(CWD, nome, input).ok

  it('lettura e ricerca solo dentro il progetto, mai i .env', () => {
    expect(ok('Read', { file_path: '/progetto/rami/rosso/index.html' })).toBe(true)
    expect(ok('Read', { file_path: 'lineage/rosso/gen-1/changelog.md' })).toBe(true)
    expect(ok('Read', { file_path: '/etc/passwd' })).toBe(false)
    expect(ok('Read', { file_path: '/progetto/../etc/passwd' })).toBe(false)
    expect(ok('Read', { file_path: '/progetto/.env' })).toBe(false)
    expect(ok('Read', { file_path: '/progetto/.env.local' })).toBe(false)
    expect(ok('Read', {})).toBe(false)
    expect(ok('Glob', { pattern: '**/*.md' })).toBe(true)
    expect(ok('Grep', { pattern: 'x', path: '/progetto/lineage' })).toBe(true)
    expect(ok('Grep', { pattern: 'x', path: '/home' })).toBe(false)
    expect(ok('Grep', { pattern: 'x', path: '/progetto/.env' })).toBe(false)
  })

  it('scrittura solo dentro .ciclo/', () => {
    expect(ok('Write', { file_path: '/progetto/.ciclo/notte-1/rosso/proposta.html' })).toBe(true)
    expect(ok('Edit', { file_path: '.ciclo/notte-1/rosso/proposta.html' })).toBe(true)
    expect(ok('Write', { file_path: '/progetto/rami/rosso/index.html' })).toBe(false)
    expect(ok('Edit', { file_path: '/progetto/.ciclo/../lineage/x' })).toBe(false)
    expect(ok('Write', { file_path: '/progetto/.ciclone/x' })).toBe(false)
    expect(ok('Write', { file_path: '/progetto/.ciclo' })).toBe(false)
  })

  it('niente shell, web o sottoagenti', () => {
    for (const nome of ['Bash', 'WebFetch', 'WebSearch', 'Task', 'NotebookEdit', 'mcp__altro__x']) expect(ok(nome, {})).toBe(false)
  })

  it('StructuredOutput (la consegna della risposta con outputFormat) è ammesso', () => {
    expect(STRUMENTO_RISPOSTA).toBe('StructuredOutput')
    expect(ok('StructuredOutput', { day: 1, rami: [], riepilogo: 'x' })).toBe(true)
  })

  it('la cartella .git non si legge né si cerca (credenziali del checkout)', () => {
    expect(ok('Read', { file_path: '/progetto/.git/config' })).toBe(false)
    expect(ok('Read', { file_path: '.git/config' })).toBe(false)
    expect(ok('Read', { file_path: '/progetto/semi/.git/HEAD' })).toBe(false)
    expect(ok('Grep', { pattern: 'token', path: '/progetto/.git' })).toBe(false)
    expect(ok('Glob', { pattern: '*', path: '.git' })).toBe(false)
    expect(ok('Glob', { pattern: '.git/**' })).toBe(false)
    expect(ok('Glob', { pattern: '**/.git/config' })).toBe(false)
    // Un segmento che solo somiglia a .git va bene; il testo cercato da Grep può nominare .git.
    expect(ok('Read', { file_path: '/progetto/.gitignore' })).toBe(true)
    expect(ok('Read', { file_path: '/progetto/docs/.github/x.md' })).toBe(true)
    expect(ok('Grep', { pattern: '.git/config' })).toBe(true)
  })

  it('.git e .env senza badare alle maiuscole (macOS)', () => {
    expect(ok('Read', { file_path: '.GIT/config' })).toBe(false)
    expect(ok('Read', { file_path: '/progetto/.Git/HEAD' })).toBe(false)
    expect(ok('Read', { file_path: '/progetto/.ENV' })).toBe(false)
    expect(ok('Grep', { pattern: 'x', path: '.GIT' })).toBe(false)
    expect(ok('Glob', { pattern: '*', path: '/progetto/.gIt' })).toBe(false)
  })

  it('Grep con qualunque glob è negato (in ripgrep l\'ultimo glob vince su !.git); con path sì', () => {
    for (const glob of ['*', '**', '**/*', '{.git,.git/**}', '{.gi?,.gi?/**}', '{[.]git,[.]git/*}', '.git/*', '*.md', '']) {
      expect(ok('Grep', { pattern: 'extraheader', glob })).toBe(false)
    }
    expect(ok('Grep', { pattern: 'extraheader', path: 'lineage/rosso' })).toBe(true)
    expect(ok('Grep', { pattern: 'extraheader', path: '/progetto/rami', output_mode: 'content', '-i': true })).toBe(true)
    expect(ok('Grep', { pattern: 'extraheader' })).toBe(true)
    // type non scavalca le esclusioni di rg (verificato: -t json non entra in .git, -t all non riapre .env).
    expect(ok('Grep', { pattern: 'x', type: 'json' })).toBe(true)
  })

  it('Glob: niente schemi che nominano .git o .env', () => {
    for (const pattern of ['.git/**', '**/.GIT/*', '.env*', '**/.Env.local', '{.git,x}/**']) {
      expect(ok('Glob', { pattern })).toBe(false)
    }
    expect(ok('Glob', { pattern: '**/*.md' })).toBe(true)
    expect(ok('Glob', { pattern: '*', path: 'lineage' })).toBe(true)
    // Solo segmenti interi: nomi che somigliano a .git o .env vanno bene.
    for (const pattern of ['.github/**', '**/.gitignore', '*.environment.ts', 'docs/.gitkeep']) {
      expect(ok('Glob', { pattern })).toBe(true)
    }
    // Un segmento che inizia con .env resta negato.
    expect(ok('Glob', { pattern: 'src/.envrc' })).toBe(false)
  })

  it('niente percorsi con ~ (il CLI li espande nella home), per ogni strumento', () => {
    expect(ok('Grep', { pattern: 'extraheader', path: '~' })).toBe(false)
    expect(ok('Grep', { pattern: 'extraheader', path: '~/work/_temp', output_mode: 'content' })).toBe(false)
    expect(ok('Grep', { pattern: 'x', path: '~/..' })).toBe(false)
    expect(ok('Glob', { pattern: '*', path: '~/.ssh' })).toBe(false)
    expect(ok('Glob', { pattern: '~/.ssh/*' })).toBe(false)
    expect(ok('Read', { file_path: '~/.git-credentials' })).toBe(false)
    expect(ok('Read', { file_path: '~' })).toBe(false)
    expect(ok('Write', { file_path: '~/.ciclo/x' })).toBe(false)
    expect(ok(STRUMENTO_VALIDA, { path: '~/x.html' })).toBe(false)
    // Il testo cercato da Grep può iniziare con ~.
    expect(ok('Grep', { pattern: '~utente' })).toBe(true)
  })

  it('Glob: uno schema assoluto deve stare nel progetto; mai «..»', () => {
    expect(ok('Glob', { pattern: '/home/runner/work/_temp/*' })).toBe(false)
    expect(ok('Glob', { pattern: '/**/*' })).toBe(false)
    expect(ok('Glob', { pattern: '/progetto/lineage/**/*.md' })).toBe(true)
    expect(ok('Glob', { pattern: '../*' })).toBe(false)
    expect(ok('Glob', { pattern: '**/../../*' })).toBe(false)
    expect(ok('Glob', { pattern: 'lineage/{rosso,..}/*' })).toBe(false)
    expect(ok('Glob', { pattern: '' })).toBe(false)
  })

  it('Grep con file_path: controllato come path', () => {
    expect(ok('Grep', { pattern: 'x', file_path: '.git/config' })).toBe(false)
    expect(ok('Grep', { pattern: 'x', file_path: '/etc/passwd' })).toBe(false)
    expect(ok('Grep', { pattern: 'x', file_path: '.env' })).toBe(false)
    expect(ok('Grep', { pattern: 'x', file_path: 'lineage/rosso/gen-1/changelog.md' })).toBe(true)
  })

  it('spazi e caratteri di controllo nei percorsi sono negati (il CLI fa trim())', () => {
    const C = '/home/runner/work/r/r'
    const no = (nome: string, input: Record<string, unknown>) => expect(permesso(C, nome, input).ok).toBe(false)
    no('Grep', { pattern: 'extraheader', path: '.git ', output_mode: 'content' })
    no('Grep', { pattern: 'extraheader', path: '.git\n', output_mode: 'content' })
    no('Grep', { pattern: 'extraheader', path: '.git\t' })
    no('Grep', { pattern: 'extraheader', path: '\r.git' })
    no('Grep', { pattern: 'x', path: ' /home/runner/work/_temp', output_mode: 'content' })
    no('Grep', { pattern: 'x', path: '.. ', output_mode: 'content' })
    no('Grep', { pattern: 'x', path: ' ../..' })
    no('Grep', { pattern: 'x', path: '.git/config ', output_mode: 'content' })
    no('Grep', { pattern: 'x', file_path: ' /etc/passwd' })
    no('Glob', { pattern: '*', path: ' /etc' })
    no('Glob', { pattern: '*', path: '.git ' })
    no('Glob', { pattern: '/home/runner/work/r/r/.. /*' })
    no('Glob', { pattern: '/home/runner/work/r/r/.git /*' })
    no('Glob', { pattern: '\t~/.ssh/*' })
    no('Glob', { pattern: ' **/*' })
    no('Read', { file_path: ' /etc/passwd' })
    no('Read', { file_path: '.git ' })
    no('Read', { file_path: 'rami/rosso/index.html\u0000' })
    no('Write', { file_path: ' .ciclo/x' })
    no(STRUMENTO_VALIDA, { path: '.ciclo/x.html ' })
  })

  it('nei percorsi solo caratteri ammessi: niente $, %, ~, \\, unicode', () => {
    for (const path of ['$HOME', '${HOME}/.ssh', '~root', '%USERPROFILE%', '%2e%2e', 'C:\\Windows', 'rami\\..\\..', 'rami/rossò', 'rami/\u2024\u2024', '\uff0e\uff0e', '']) {
      expect(ok('Grep', { pattern: 'x', path })).toBe(false)
      expect(ok('Read', { file_path: path })).toBe(false)
    }
    expect(ok('Grep', { pattern: 'x', path: '/c/Windows' })).toBe(false)
    expect(ok('Grep', { pattern: 'x', path: null })).toBe(false)
    expect(ok('Read', { file_path: 42 })).toBe(false)
    expect(ok('Glob', { pattern: '$HOME/*' })).toBe(false)
    expect(ok('Glob', { pattern: 'a/**/..' })).toBe(false)
    expect(ok('Glob', { pattern: '**/.git' })).toBe(false)
    expect(ok('Glob', { pattern: 'lineage/{x,.git}/*' })).toBe(false)
    expect(ok('Glob', { pattern: '*', notebook_path: '/etc/x.ipynb' })).toBe(false)
  })

  it('i percorsi ordinari passano ancora', () => {
    expect(ok('Read', { file_path: 'rami/rosso/index.html' })).toBe(true)
    expect(ok('Read', { file_path: 'lineage/x/gen-1/changelog.md' })).toBe(true)
    expect(ok('Read', { file_path: './engine/CONTRATTO-SEME.md' })).toBe(true)
    expect(ok('Write', { file_path: '.ciclo/notte-1/x/proposta.html' })).toBe(true)
    expect(ok('Edit', { file_path: '/progetto/.ciclo/notte-1/x/proposta.html' })).toBe(true)
    expect(ok(STRUMENTO_VALIDA, { path: '.ciclo/notte-1/x/proposta.html' })).toBe(true)
    expect(ok('Glob', { pattern: 'lineage/**/changelog.md' })).toBe(true)
    expect(ok('Glob', { pattern: 'rami/*/index.html', path: 'rami' })).toBe(true)
    expect(ok('Glob', { pattern: 'lineage/{rosso,viola}/gen-[0-9]/*.md' })).toBe(true)
    expect(ok('Grep', { pattern: 'x', path: 'engine' })).toBe(true)
    expect(ok('Grep', { pattern: 'nome con spazi e $simboli ~', path: 'engine', output_mode: 'content' })).toBe(true)
  })

  it('valida_seme solo su file dentro .ciclo/ (mai .git)', () => {
    expect(ok(STRUMENTO_VALIDA, { path: '.ciclo/notte-1/rosso/proposta.html' })).toBe(true)
    expect(ok(STRUMENTO_VALIDA, { path: '/progetto/.ciclo/notte-1/rosso/figlio.html' })).toBe(true)
    expect(ok(STRUMENTO_VALIDA, { path: 'rami/rosso/index.html' })).toBe(false)
    expect(ok(STRUMENTO_VALIDA, { path: '/progetto/.git/config' })).toBe(false)
    expect(ok(STRUMENTO_VALIDA, { path: '/progetto/.ciclo/../.env' })).toBe(false)
    expect(ok(STRUMENTO_VALIDA, {})).toBe(false)
  })
  it('guarda: un ramo con id valido, cartella e file solo dentro .ciclo/', () => {
    expect(ok(STRUMENTO_GUARDA, { ramo: 'rosso', cartella: '.ciclo/notte-1/rosso' })).toBe(true)
    expect(ok(STRUMENTO_GUARDA, { ramo: 'rosso', cartella: '.ciclo/notte-1/rosso', file: '.ciclo/notte-1/rosso/proposta.html' })).toBe(true)
    expect(ok(STRUMENTO_GUARDA, { ramo: 'rosso', cartella: 'rami/rosso' })).toBe(false)
    expect(ok(STRUMENTO_GUARDA, { ramo: 'rosso', cartella: '.ciclo' })).toBe(false)
    expect(ok(STRUMENTO_GUARDA, { ramo: 'rosso', cartella: '.ciclo/x', file: 'rami/rosso/index.html' })).toBe(false)
    expect(ok(STRUMENTO_GUARDA, { ramo: 'rosso', cartella: '.ciclo/../x' })).toBe(false)
    expect(ok(STRUMENTO_GUARDA, { ramo: '../rosso', cartella: '.ciclo/x' })).toBe(false)
    expect(ok(STRUMENTO_GUARDA, { cartella: '.ciclo/x' })).toBe(false)
  })
})

describe('ambienteAgente', () => {
  it('passa solo l\'elenco ammesso, senza nomi da segreto salvo ANTHROPIC_API_KEY', () => {
    const env = ambienteAgente({
      PATH: '/bin', HOME: '/h', TMPDIR: '/t', TMP: '/t1', TEMP: '/t2', LANG: 'it_IT.UTF-8', LC_ALL: 'C',
      NODE_OPTIONS: '--x', ANTHROPIC_API_KEY: 'k', ANTHROPIC_BASE_URL: 'http://stub', CLAUDE_CODE_MAX_RETRIES: '0',
      // fuori elenco
      TURSO_KERNEL_URL: 'libsql://x', TURSO_KERNEL_TOKEN: 't', SESSION_SECRET: 's', INVITE_CODE: 'i', SONDA_PIN: 'p',
      GITHUB_TOKEN: 'g', GITHUB_REPOSITORY: 'a/b', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'a', AWS_SECRET_ACCESS_KEY: 'w',
      ANTHROPIC_AUTH_TOKEN: 'o', USER: 'u', SHELL: '/bin/zsh',
      // nell'elenco ma con un nome da segreto
      NODE_AUTH_TOKEN: 'npm', CLAUDE_CODE_OAUTH_TOKEN: 'oa', CLAUDE_API_KEY: 'c', LC_PASSWORD: 'p',
    })
    expect(env).toEqual({
      PATH: '/bin', HOME: '/h', TMPDIR: '/t', TMP: '/t1', TEMP: '/t2', LANG: 'it_IT.UTF-8', LC_ALL: 'C',
      NODE_OPTIONS: '--x', ANTHROPIC_API_KEY: 'k', ANTHROPIC_BASE_URL: 'http://stub', CLAUDE_CODE_MAX_RETRIES: '0',
      CLAUDE_AGENT_SDK_CLIENT_APP: 'experiment-loop/ciclo-notturno',
    })
  })
})

describe('budgetUsd', () => {
  it('CICLO_BUDGET_USD se è un numero positivo, altrimenti 5', () => {
    expect(budgetUsd(undefined)).toBe(5)
    expect(budgetUsd('')).toBe(5)
    expect(budgetUsd('abc')).toBe(5)
    expect(budgetUsd('0')).toBe(5)
    expect(budgetUsd('-3')).toBe(5)
    expect(budgetUsd('12.5')).toBe(12.5)
  })
})

describe('esitoValidaSeme', () => {
  const radice = path.resolve('.')
  let tmp: string
  beforeEach(() => {
    fs.mkdirSync(path.join(radice, '.ciclo'), { recursive: true })
    tmp = fs.mkdtempSync(path.join(radice, '.ciclo', 'test-valida-'))
  })
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

  it('un seme valido dentro .ciclo/ dà «Nessun errore»', () => {
    fs.copyFileSync(path.join(radice, 'semi', 'esempio', 'index.html'), path.join(tmp, 'proposta.html'))
    const r = esitoValidaSeme(radice, path.relative(radice, path.join(tmp, 'proposta.html')))
    expect(r.errore).toBe(false)
    expect(r.testo).toContain('Nessun errore')
  })

  it('un file non valido dà righe ERRORE:', () => {
    fs.writeFileSync(path.join(tmp, 'p.html'), '<html><body>niente dichiarazione</body></html>')
    const r = esitoValidaSeme(radice, path.join(tmp, 'p.html'))
    expect(r.errore).toBe(true)
    expect(r.testo).toMatch(/^ERRORE: /m)
  })

  it('rifiuta file fuori da .ciclo/ (anche dentro il progetto) o inesistenti', () => {
    for (const f of ['semi/esempio/index.html', '.git/config', path.join(os.tmpdir(), 'x.html'), '.ciclo/non/esiste.html']) {
      const r = esitoValidaSeme(radice, f)
      expect(r.errore).toBe(true)
      expect(r.testo).toMatch(/^ERRORE: /)
    }
  })
})
