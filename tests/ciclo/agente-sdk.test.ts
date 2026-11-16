import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ambienteAgente, esitoValidaSeme, permesso, STRUMENTO_VALIDA } from '@/lib/ciclo/agente-sdk'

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

  it('niente shell, web o sottoagenti; valida_seme sì', () => {
    for (const nome of ['Bash', 'WebFetch', 'WebSearch', 'Task', 'NotebookEdit', 'mcp__altro__x']) expect(ok(nome, {})).toBe(false)
    expect(ok(STRUMENTO_VALIDA, { path: 'x' })).toBe(true)
  })
})

describe('ambienteAgente', () => {
  it('toglie i segreti del kernel e lascia la chiave dell\'API', () => {
    const env = ambienteAgente({
      PATH: '/bin', HOME: '/h', ANTHROPIC_API_KEY: 'k', TURSO_KERNEL_URL: 'libsql://x', TURSO_KERNEL_TOKEN: 't',
      SESSION_SECRET: 's', INVITE_CODE: 'i', SONDA_PIN: 'p', GITHUB_TOKEN: 'g', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'a',
    })
    expect(env).toMatchObject({ PATH: '/bin', HOME: '/h', ANTHROPIC_API_KEY: 'k' })
    for (const k of ['TURSO_KERNEL_URL', 'TURSO_KERNEL_TOKEN', 'SESSION_SECRET', 'INVITE_CODE', 'SONDA_PIN', 'GITHUB_TOKEN', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN']) {
      expect(env).not.toHaveProperty(k)
    }
  })
})

describe('esitoValidaSeme', () => {
  const radice = path.resolve('.')

  it('il seme di esempio è valido', () => {
    const r = esitoValidaSeme(radice, 'semi/esempio/index.html')
    expect(r.errore).toBe(false)
    expect(r.testo).toContain('Nessun errore')
  })

  it('un file non valido dà righe ERRORE:', () => {
    const tmp = fs.mkdtempSync(path.join(radice, '.test-tmp-valida-'))
    try {
      fs.writeFileSync(path.join(tmp, 'p.html'), '<html><body>niente dichiarazione</body></html>')
      const r = esitoValidaSeme(radice, path.join(tmp, 'p.html'))
      expect(r.errore).toBe(true)
      expect(r.testo).toMatch(/^ERRORE: /m)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('rifiuta file fuori dal progetto o inesistenti', () => {
    expect(esitoValidaSeme(radice, path.join(os.tmpdir(), 'x.html')).errore).toBe(true)
    expect(esitoValidaSeme(radice, 'non/esiste.html').errore).toBe(true)
  })
})
