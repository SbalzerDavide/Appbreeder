import { describe, it, expect, afterEach } from 'vitest'
import { initSchema } from '@/lib/kernel/db'
import { validateEvent, insertAttributedEvents, insertEvents } from '@/lib/kernel/telemetry'
import { makeTestDb } from './helpers/testdb'

let teardown: (() => void) | null = null
afterEach(() => { teardown?.(); teardown = null })

describe('validateEvent', () => {
  it('accetta un click valido', () => {
    const e = validateEvent({ type: 'click', selector: 'button', text: 'ciao', x: 10, y: 20 })
    // Il testo di un click è derivato dagli elementi UI (etichetta), non contenuto digitato: si conserva.
    expect(e).toMatchObject({ type: 'click', selector: 'button', text: 'ciao' })
  })
  it('rifiuta un tipo sconosciuto', () => {
    expect(validateEvent({ type: 'teleport' })).toBeNull()
  })
  it('rifiuta input non-oggetto', () => {
    expect(validateEvent(null)).toBeNull()
    expect(validateEvent('x')).toBeNull()
  })
  it('per gli eventi input accetta len numerico e lo salva in meta.len (privacy)', () => {
    const e = validateEvent({ type: 'input', selector: 'input#a', len: 7 })
    expect(e?.text).toBeNull()
    expect(e?.meta).toMatchObject({ len: 7 })
  })
  it('normalizza valori di len assurdi o mancanti', () => {
    expect(validateEvent({ type: 'input', len: -5 })?.meta).toMatchObject({ len: 0 })
    expect(validateEvent({ type: 'input', len: 3.9 })?.meta).toMatchObject({ len: 3 })
    expect(validateEvent({ type: 'input', len: 1e12 })?.meta).toMatchObject({ len: 10_000 })
    expect(validateEvent({ type: 'input', len: 'sette' })?.meta).toMatchObject({ len: 0 })
    expect(validateEvent({ type: 'input', len: Number.NaN })?.meta).toMatchObject({ len: 0 })
    expect(validateEvent({ type: 'input' })?.meta).toMatchObject({ len: 0 })
  })
  it('accetta t (client_ts) e seq plausibili, scarta valori assurdi', () => {
    const now = Date.now()
    const ok = validateEvent({ type: 'click', t: now, seq: 3 })
    expect(ok?.t).toBe(now)
    expect(ok?.seq).toBe(3)
    // Valori assurdi o malformati: il campo viene scartato, l'evento resta valido.
    expect(validateEvent({ type: 'click', t: -1, seq: -1 })).toMatchObject({ type: 'click' })
    expect(validateEvent({ type: 'click', t: -1 })?.t).toBeUndefined()
    expect(validateEvent({ type: 'click', t: 5_000_000_000_000 })?.t).toBeUndefined() // oltre il 2100
    expect(validateEvent({ type: 'click', t: 12 })?.t).toBeUndefined() // passato remoto
    expect(validateEvent({ type: 'click', t: 'ora' })?.t).toBeUndefined()
    expect(validateEvent({ type: 'click', seq: -1 })?.seq).toBeUndefined()
    expect(validateEvent({ type: 'click', seq: 1e12 })?.seq).toBeUndefined()
    expect(validateEvent({ type: 'click', seq: Number.NaN })?.seq).toBeUndefined()
    expect(validateEvent({ type: 'click', seq: 0 })?.seq).toBe(0) // zero è legittimo
  })
  it('meta oltre 1024 caratteri serializzati viene scartato (len-only per gli input)', () => {
    const bigMeta = { campagna: 'x'.repeat(2000) }
    const click = validateEvent({ type: 'click', meta: bigMeta })
    expect(click?.meta).toBeUndefined()
    const input = validateEvent({ type: 'input', len: 5, meta: bigMeta })
    expect(input?.meta).toEqual({ len: 5 })
    // Meta piccolo resta intatto.
    expect(validateEvent({ type: 'click', meta: { ok: 1 } })?.meta).toEqual({ ok: 1 })
  })
})

describe('insertEvents', () => {
  it('inserisce eventi validi con il contesto e ignora quelli nulli', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    const ctx = { sessionId: 's1', userId: 'u1', branchId: 'rosso', generation: 0 }
    const n = await insertEvents(client, ctx, [
      { type: 'pageview', path: '/b/rosso' },
      { type: 'click', selector: 'button', text: 'x' },
    ])
    expect(n).toBe(2)
    const rows = await client.execute('SELECT type, branch_id, generation, user_id FROM events ORDER BY type')
    expect(rows.rows).toHaveLength(2)
    expect(rows.rows[0].branch_id).toBe('rosso')
    expect(rows.rows[0].user_id).toBe('u1')
  })

  it('un evento input arrivato con un campo text non persiste mai il contenuto (difesa in profondità)', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    const ctx = { sessionId: 's1', userId: 'u1', branchId: 'rosso', generation: 0 }
    const n = await insertEvents(client, ctx, [
      {
        type: 'input',
        selector: 'input#segreti',
        text: 'segretissimo',
        len: 12,
        meta: { text: 'altro-segreto', campagna: 'ok' },
      },
    ])
    expect(n).toBe(1)
    const res = await client.execute('SELECT * FROM events')
    expect(res.rows).toHaveLength(1)
    const row = res.rows[0]
    // La colonna text è sempre NULL: il contenuto digitato non viene mai memorizzato.
    expect(row.text).toBeNull()
    // Il contenuto non compare in NESSUNA colonna della riga, meta compresa.
    const serialized = JSON.stringify(res.rows[0])
    expect(serialized).not.toContain('segretissimo')
    expect(serialized).not.toContain('altro-segreto')
    const meta = JSON.parse(String(row.meta))
    expect(meta).toMatchObject({ len: 12, campagna: 'ok' })
    expect(meta).not.toHaveProperty('text')
  })

  it('client_ts e seq fanno round-trip nelle colonne dedicate (null se assenti)', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    const ctx = { sessionId: 's1', userId: 'u1', branchId: 'rosso', generation: 0 }
    const t = Date.now()
    const n = await insertEvents(client, ctx, [
      { type: 'click', selector: 'button', t, seq: 0 },
      { type: 'heartbeat', t: t + 10, seq: 1 },
      { type: 'pageview' }, // senza t/seq → colonne NULL
    ])
    expect(n).toBe(3)
    const res = await client.execute('SELECT type, client_ts, seq FROM events ORDER BY seq')
    const byType = Object.fromEntries(res.rows.map((r) => [r.type, r]))
    expect(Number(byType.click.client_ts)).toBe(t)
    expect(Number(byType.click.seq)).toBe(0)
    expect(Number(byType.heartbeat.client_ts)).toBe(t + 10)
    expect(Number(byType.heartbeat.seq)).toBe(1)
    expect(byType.pageview.client_ts).toBeNull()
    expect(byType.pageview.seq).toBeNull()
  })
})

describe('insertAttributedEvents', () => {
  it('attribuisce ogni gruppo al ramo del path e non eredita il ramo precedente', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await initSchema(client)
    await client.batch([
      {
        sql: `INSERT INTO branches
              (id, status, parent_id, born_generation, current_generation, created_at)
              VALUES ('blu', 'alive', 'rosso', 1, 4, 1)`,
        args: [],
      },
      {
        sql: `INSERT INTO generations (branch_id, number, model, created_at)
              VALUES ('blu', 4, 'test', 1)`,
        args: [],
      },
    ], 'write')

    await insertAttributedEvents(client, { sessionId: 's1', userId: 'u1' }, [
      { type: 'pageview', path: '/b/rosso' },
      { type: 'click', path: '/b/blu/pagina', selector: 'button' },
      { type: 'input', path: '/b/blu/pagina', selector: 'input', len: 8 },
      { type: 'heartbeat', path: '/fuori' },
      { type: 'error', path: '/b/inesistente', text: 'boom' },
    ])

    const result = await client.execute(
      'SELECT type, branch_id, generation FROM events ORDER BY type'
    )
    const byType = Object.fromEntries(result.rows.map((row) => [String(row.type), row]))
    expect(byType.pageview.branch_id).toBe('rosso')
    expect(Number(byType.pageview.generation)).toBe(0)
    expect(byType.click.branch_id).toBe('blu')
    expect(Number(byType.click.generation)).toBe(4)
    const input = result.rows.find((row) => row.type === 'input')
    expect(input?.branch_id).toBe('blu')
    const inputRow = await client.execute("SELECT meta FROM events WHERE type = 'input'")
    expect(JSON.parse(String(inputRow.rows[0].meta)).len).toBe(8)
    expect(byType.heartbeat.branch_id).toBeNull()
    expect(byType.error.branch_id).toBeNull()
  })
})
