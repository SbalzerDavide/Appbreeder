import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { initSchema } from '@/lib/kernel/db'
import { getBranch } from '@/lib/kernel/branches'
import { semina } from '@/lib/kernel/semi/semina'
import { prossimoId, POOL_ID } from '@/lib/kernel/semi/id-ramo'
import { makeTestDb } from '../helpers/testdb'

const DICH = { nome: 'prova', descrizione: 'Un seme di prova.', leve: [], librerie: [] }

function seme(dich: unknown = DICH): string {
  return `<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8">
<script type="application/json" id="seme">${JSON.stringify(dich)}</script>
<title>Prova</title>
</head>
<body>
<button id="b">vai</button>
<script>
  document.getElementById('b').addEventListener('click', async () => { await ramo.crea('x', { a: 1 }) })
</script>
</body>
</html>
`
}

let tmp: string
let teardown: (() => void) | null = null
let client: Awaited<ReturnType<typeof makeTestDb>>['client']
const vecchi = { r: process.env.RAMI_DIR, l: process.env.LINEAGE_DIR }

function scriviSeme(html = seme(), nome = 'x'): string {
  const dir = path.join(tmp, 'semi', nome)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'index.html'), html)
  return dir
}

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'semina-'))
  process.env.RAMI_DIR = path.join(tmp, 'rami')
  process.env.LINEAGE_DIR = path.join(tmp, 'lineage')
  const t = await makeTestDb()
  client = t.client
  teardown = t.cleanup
})
afterEach(() => {
  teardown?.(); teardown = null
  fs.rmSync(tmp, { recursive: true, force: true })
  if (vecchi.r === undefined) delete process.env.RAMI_DIR; else process.env.RAMI_DIR = vecchi.r
  if (vecchi.l === undefined) delete process.env.LINEAGE_DIR; else process.env.LINEAGE_DIR = vecchi.l
})

describe('semina', () => {
  it('assegna gli id del pool in ordine; un ramo archiviato occupa ancora il suo id', async () => {
    const d = scriviSeme()
    expect((await semina(client, { percorso: d })).id).toBe('rosso')
    expect((await semina(client, { percorso: d })).id).toBe('blu')
    await client.execute(`UPDATE branches SET status = 'archived' WHERE id = 'rosso'`)
    expect(await prossimoId(client)).toBe('verde')
    expect(POOL_ID[0]).toBe('rosso')
  })

  it('dopo il pool usa ramo-<n>', async () => {
    await initSchema(client)
    for (const id of POOL_ID) {
      await client.execute({ sql: `INSERT INTO branches (id, status, born_generation, current_generation, created_at) VALUES (?, 'alive', 0, 0, 1)`, args: [id] })
    }
    expect(await prossimoId(client)).toBe('ramo-1')
  })

  it('crea file, riga ramo e generazione 0', async () => {
    const html = seme()
    const { id, avvisi } = await semina(client, { percorso: scriviSeme(html) })
    expect(avvisi).toEqual([])
    expect(fs.readFileSync(path.join(tmp, 'rami', id, 'index.html'), 'utf8')).toBe(html)
    const gen0 = path.join(tmp, 'lineage', id, 'gen-0')
    expect(fs.readFileSync(path.join(gen0, 'index.html'), 'utf8')).toBe(html)
    expect(fs.existsSync(path.join(gen0, 'changelog.md'))).toBe(true)
    const b = await getBranch(client, id)
    expect(b).toMatchObject({ status: 'alive', current_generation: 0, parent_id: null })
    const row = (await client.execute({ sql: `SELECT born_generation FROM branches WHERE id = ?`, args: [id] })).rows[0]
    expect(Number(row.born_generation)).toBe(0)
    const g = (await client.execute({ sql: `SELECT number, model, changelog FROM generations WHERE branch_id = ?`, args: [id] })).rows
    expect(g).toHaveLength(1)
    expect(Number(g[0].number)).toBe(0)
    expect(g[0].model).toBe('seed')
    expect(g[0].changelog).toBe('Seme «prova»: Un seme di prova.')
  })

  it('accetta anche il percorso del file', async () => {
    const d = scriviSeme()
    expect((await semina(client, { percorso: path.join(d, 'index.html') })).id).toBe('rosso')
  })

  it('rifiuta un seme non valido senza creare nulla', async () => {
    const d = scriviSeme(seme({ nome: 'x' }))
    await expect(semina(client, { percorso: d })).rejects.toThrow(/descrizione/)
    expect(fs.existsSync(path.join(tmp, 'rami'))).toBe(false)
    expect(fs.existsSync(path.join(tmp, 'lineage'))).toBe(false)
    await initSchema(client)
    expect((await client.execute(`SELECT id FROM branches`)).rows).toHaveLength(0)
  })

  it('rifiuta un id già esistente e un id non valido', async () => {
    const d = scriviSeme()
    await semina(client, { percorso: d, id: 'mio' })
    await expect(semina(client, { percorso: d, id: 'mio' })).rejects.toThrow(/esiste già/)
    await expect(semina(client, { percorso: d, id: 'Bad Id' })).rejects.toThrow(/id/i)
  })
})
