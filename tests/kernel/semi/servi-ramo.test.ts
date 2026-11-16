import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { iniettaKernel } from '@/lib/kernel/semi/servi-ramo'
import { idValido, dirRami, dirLineage } from '@/lib/kernel/semi/percorsi'
import { leggiSeme } from '@/lib/kernel/semi/servi-ramo'

const CFG = { ramo: 'blu', io: 'abc' }
const TAG = '<script>window.__ESPERIMENTO={"ramo":"blu","io":"abc"}</script><script src="/kernel/cliente.js"></script>'

describe('iniettaKernel', () => {
  it('dopo <head> e prima di <title>', () => {
    const out = iniettaKernel('<!doctype html><html><head><title>x</title></head><body><script>1</script></body></html>', CFG)
    expect(out).toContain('window.__ESPERIMENTO={"ramo":"blu","io":"abc"}')
    expect(out).toContain('<script src="/kernel/cliente.js"></script>')
    expect(out).toContain('<head>' + TAG + '<title>')
  })
  it('senza <head>: prima del primo <script', () => {
    const out = iniettaKernel('<!doctype html><p>a</p><script>1</script>', CFG)
    expect(out).toBe('<!doctype html><p>a</p>' + TAG + '<script>1</script>')
  })
  it('senza head né script: dopo il doctype (case-insensitive)', () => {
    expect(iniettaKernel('<!DOCTYPE html><p>a</p>', CFG)).toBe('<!DOCTYPE html>' + TAG + '<p>a</p>')
  })
  it('senza doctype: all\'inizio', () => {
    expect(iniettaKernel('<p>a</p>', CFG)).toBe(TAG + '<p>a</p>')
  })
  it('neutralizza </script> nei valori', () => {
    const out = iniettaKernel('<head></head>', { ramo: '</script><b>', io: 'x' })
    expect(out).not.toContain('</script><b>')
    expect(out).toContain('\\u003c/script>')
  })
})

describe('idValido', () => {
  it('accetta e rifiuta', () => {
    expect(idValido('blu')).toBe(true)
    expect(idValido('ramo-3')).toBe(true)
    for (const x of ['../x', 'Blu', 'a/b', 'a'.repeat(33), '']) expect(idValido(x)).toBe(false)
  })
})

// Le cartelle vengono dall'ambiente: questi test lo azzerano e poi lo rimettono com'era, così
// passano anche quando `npm test` gira con RAMI_DIR/LINEAGE_DIR impostate (il gate del ciclo).
const ENV_ORIGINALE = { RAMI_DIR: process.env.RAMI_DIR, LINEAGE_DIR: process.env.LINEAGE_DIR }
function ripristinaEnv() {
  for (const [k, v] of Object.entries(ENV_ORIGINALE)) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v
  }
}

describe('dirRami / dirLineage', () => {
  beforeEach(() => { delete process.env.RAMI_DIR; delete process.env.LINEAGE_DIR })
  afterEach(ripristinaEnv)
  it('default assoluti', () => {
    expect(dirRami()).toBe(path.resolve(process.cwd(), 'rami'))
    expect(dirLineage()).toBe(path.resolve(process.cwd(), 'lineage'))
  })
  it('da env', () => {
    process.env.RAMI_DIR = '/tmp/xr'
    expect(dirRami()).toBe('/tmp/xr')
  })
})

describe('leggiSeme', () => {
  afterEach(ripristinaEnv)
  it('legge index.html; invalido o assente -> null', async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'rami-'))
    fs.mkdirSync(path.join(d, 'blu'))
    fs.writeFileSync(path.join(d, 'blu', 'index.html'), '<p>ciao</p>')
    process.env.RAMI_DIR = d
    expect(await leggiSeme('blu')).toBe('<p>ciao</p>')
    expect(await leggiSeme('../blu')).toBeNull()
    expect(await leggiSeme('rosso')).toBeNull()
  })
})
