import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { Client } from '@libsql/client'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { makeTestDb } from '../kernel/helpers/testdb'
import { initSchema } from '@/lib/kernel/db'
import { getBranch } from '@/lib/kernel/branches'
import { getUserByNickname } from '@/lib/kernel/users'
import { verifyPin } from '@/lib/kernel/auth'
import { semina } from '@/lib/kernel/semi/semina'
import { applicaProposta } from '@/lib/ciclo/applica'
import { assicuraSonda } from '@/lib/ciclo/sonda'
import type { controllaSalute } from '@/lib/ciclo/salute'

function seme(titolo: string, extra = ''): string {
  const dich = { nome: 'prova', descrizione: 'Un seme di prova.', leve: [], librerie: [] }
  return `<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8">
<script type="application/json" id="seme">${JSON.stringify(dich)}</script>
<title>${titolo}</title>
</head>
<body>
<button id="b">vai</button>
<script>
  document.getElementById('b').addEventListener('click', async () => { await ramo.crea('x', { a: 1 }) })
  ${extra}
</script>
</body>
</html>
`
}

let db: Client
let cleanup: () => void
let tmp: string
let id: string
const vecchi = { r: process.env.RAMI_DIR, l: process.env.LINEAGE_DIR }
const ORIGINALE = seme('Originale')

const saluteOk: typeof controllaSalute = async ({ screenshot }) => {
  fs.mkdirSync(path.dirname(screenshot), { recursive: true })
  fs.writeFileSync(screenshot, Buffer.from([0x89, 0x50, 0x4e, 0x47, 9]))
  return { ok: true }
}
const testOk = async () => true

function viva(): string {
  return path.join(tmp, 'rami', id, 'index.html')
}
function lineage(...p: string[]): string {
  return path.join(tmp, 'lineage', id, ...p)
}
async function generazioni(): Promise<number> {
  const r = await db.execute({ sql: 'SELECT COUNT(*) AS n FROM generations WHERE branch_id = ?', args: [id] })
  return Number(r.rows[0].n)
}
function opz(extra: Partial<Parameters<typeof applicaProposta>[1]> = {}): Parameters<typeof applicaProposta>[1] {
  return {
    id,
    propostaHtml: seme('Proposta'),
    changelog: 'Titolo nuovo.',
    digest: '# Digest',
    modello: 'claude-test',
    base: 'http://localhost:9',
    invito: 'invito',
    pin: '9999',
    eseguiTest: testOk,
    salute: saluteOk,
    ...extra,
  }
}

beforeEach(async () => {
  ;({ client: db, cleanup } = await makeTestDb())
  await initSchema(db)
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'applica-'))
  process.env.RAMI_DIR = path.join(tmp, 'rami')
  process.env.LINEAGE_DIR = path.join(tmp, 'lineage')
  const dir = path.join(tmp, 'semi', 'x')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'index.html'), ORIGINALE)
  ;({ id } = await semina(db, { percorso: dir }))
})
afterEach(() => {
  cleanup()
  fs.rmSync(tmp, { recursive: true, force: true })
  if (vecchi.r === undefined) delete process.env.RAMI_DIR; else process.env.RAMI_DIR = vecchi.r
  if (vecchi.l === undefined) delete process.env.LINEAGE_DIR; else process.env.LINEAGE_DIR = vecchi.l
})

/** Nessuna traccia di una generazione 1: niente riga, niente bump, niente cartella. */
async function nessunaGenerazione() {
  expect(await generazioni()).toBe(1)
  expect((await getBranch(db, id))?.current_generation).toBe(0)
  expect(fs.existsSync(lineage('gen-1'))).toBe(false)
}

describe('applicaProposta', () => {
  it('proposta valida, test e salute ok → generazione 1 installata e registrata', async () => {
    const esito = await applicaProposta(db, opz())
    expect(esito).toEqual({ applicata: true, generazione: 1 })
    expect(fs.readFileSync(viva(), 'utf8')).toBe(seme('Proposta'))
    expect((await getBranch(db, id))?.current_generation).toBe(1)
    expect(fs.readFileSync(lineage('gen-1', 'index.html'), 'utf8')).toBe(seme('Proposta'))
    expect(fs.statSync(lineage('gen-1', 'screenshot.png')).size).toBeGreaterThan(0)
    expect(fs.existsSync(lineage('gen-1-scartata.md'))).toBe(false)
  })

  it('proposta con localStorage → scartata dal validatore, file invariato, nessuna generazione', async () => {
    let chiamati = 0
    const esito = await applicaProposta(db, opz({
      propostaHtml: seme('Proposta', "localStorage.setItem('a', '1')"),
      eseguiTest: async () => { chiamati++; return true },
    }))
    expect(esito.applicata).toBe(false)
    if (esito.applicata) return
    expect(esito.motivo).toContain('localStorage')
    expect(chiamati).toBe(0)
    expect(fs.readFileSync(viva(), 'utf8')).toBe(ORIGINALE)
    await nessunaGenerazione()
    expect(fs.readFileSync(lineage('gen-1-scartata.md'), 'utf8')).toContain('localStorage')
  })

  it('test falliti → ripristino byte per byte e gen-1-scartata.md', async () => {
    // Byte non UTF-8 validi: il ripristino deve copiare i byte, non ricodificare testo.
    const originaleGrezzo = Buffer.concat([Buffer.from(ORIGINALE), Buffer.from([0xff, 0xfe, 0x00])])
    fs.writeFileSync(viva(), originaleGrezzo)
    let installata = ''
    const esito = await applicaProposta(db, opz({
      eseguiTest: async () => { installata = fs.readFileSync(viva(), 'utf8'); return false },
    }))
    expect(installata).toBe(seme('Proposta'))
    expect(esito.applicata).toBe(false)
    if (esito.applicata) return
    expect(esito.motivo).toMatch(/test/i)
    expect(fs.readFileSync(viva()).equals(originaleGrezzo)).toBe(true)
    await nessunaGenerazione()
    const scartata = fs.readFileSync(lineage('gen-1-scartata.md'), 'utf8')
    expect(scartata).toContain(esito.motivo)
    expect(scartata).toContain('Titolo nuovo.')
  })

  it('salute negativa → ripristino, il motivo riporta il pageerror', async () => {
    const esito = await applicaProposta(db, opz({ salute: async () => ({ ok: false, motivo: 'pageerror: x' }) }))
    expect(esito.applicata).toBe(false)
    if (esito.applicata) return
    expect(esito.motivo).toContain('pageerror')
    expect(fs.readFileSync(viva(), 'utf8')).toBe(ORIGINALE)
    await nessunaGenerazione()
    expect(fs.readFileSync(lineage('gen-1-scartata.md'), 'utf8')).toContain('pageerror')
  })

  it('salute che lancia (server giù) → applicata: false con motivo e ripristino', async () => {
    const esito = await applicaProposta(db, opz({
      salute: async () => { throw new Error('connect ECONNREFUSED 127.0.0.1:9') },
    }))
    expect(esito.applicata).toBe(false)
    if (esito.applicata) return
    expect(esito.motivo).toContain('ECONNREFUSED')
    expect(fs.readFileSync(viva(), 'utf8')).toBe(ORIGINALE)
    await nessunaGenerazione()
    expect(fs.existsSync(lineage('gen-1-scartata.md'))).toBe(true)
  })

  it('test che lanciano → applicata: false e ripristino', async () => {
    const esito = await applicaProposta(db, opz({ eseguiTest: async () => { throw new Error('spawn npm ENOENT') } }))
    expect(esito.applicata).toBe(false)
    expect(fs.readFileSync(viva(), 'utf8')).toBe(ORIGINALE)
    await nessunaGenerazione()
  })

  it('ramo archiviato → applicata: false senza scrivere nulla', async () => {
    await db.execute({ sql: `UPDATE branches SET status = 'archived' WHERE id = ?`, args: [id] })
    const prima = fs.readdirSync(lineage())
    const esito = await applicaProposta(db, opz())
    expect(esito.applicata).toBe(false)
    expect(fs.readFileSync(viva(), 'utf8')).toBe(ORIGINALE)
    expect(fs.readdirSync(lineage())).toEqual(prima)
    await nessunaGenerazione()
  })

  it('ramo inesistente → applicata: false senza scrivere nulla', async () => {
    const esito = await applicaProposta(db, opz({ id: 'zz-nessuno' }))
    expect(esito.applicata).toBe(false)
    if (esito.applicata) return
    expect(esito.motivo).toContain('zz-nessuno')
    expect(fs.existsSync(path.join(tmp, 'rami', 'zz-nessuno'))).toBe(false)
    expect(fs.existsSync(path.join(tmp, 'lineage', 'zz-nessuno'))).toBe(false)
  })
})

describe('assicuraSonda', () => {
  it('crea hc_probe con il PIN della sonda, una volta sola', async () => {
    await assicuraSonda(db, '4321')
    await assicuraSonda(db, '4321')
    const u = await getUserByNickname(db, 'hc_probe')
    expect(u).not.toBeNull()
    expect(verifyPin('4321', u!.pin_hash, u!.pin_salt)).toBe(true)
    const n = await db.execute(`SELECT COUNT(*) AS n FROM users WHERE nickname = 'hc_probe'`)
    expect(Number(n.rows[0].n)).toBe(1)
  })
})
