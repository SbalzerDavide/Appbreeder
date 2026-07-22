import { describe, it, expect, afterEach } from 'vitest'
import { DDL, assicuraStoria } from '@/app/b/viola/db'
import { makeTestDb } from '../kernel/helpers/testdb'

let teardown: (() => void) | null = null
afterEach(() => { teardown?.(); teardown = null })

describe('storia della fune', () => {
  it('non scrive nulla se non è passata alcuna mezzanotte', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await client.executeMultiple(DDL)
    const mezzogiorno = new Date(2026, 0, 10, 12, 0, 0).getTime()
    await client.execute({
      sql: 'INSERT INTO fune (id, valore, aggiornato_a) VALUES (1, 40, ?)',
      args: [mezzogiorno],
    })
    await assicuraStoria(client, mezzogiorno + 60_000)
    const storia = await client.execute('SELECT * FROM fune_storia')
    expect(storia.rows).toHaveLength(0)
  })

  it('ricostruisce tutte le mezzanotti saltate col decadimento, idempotente', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await client.executeMultiple(DDL)
    // ultima spinta il 10 gennaio alle 18:00 (valore 80); prima visita successiva
    // il 13 gennaio alle 09:00 → vanno registrati i giorni 10, 11 e 12.
    const spintaTs = new Date(2026, 0, 10, 18, 0, 0).getTime()
    const visitaTs = new Date(2026, 0, 13, 9, 0, 0).getTime()
    await client.execute({
      sql: 'INSERT INTO fune (id, valore, aggiornato_a) VALUES (1, 80, ?)',
      args: [spintaTs],
    })
    await assicuraStoria(client, visitaTs)
    await assicuraStoria(client, visitaTs) // idempotente
    const storia = await client.execute('SELECT giorno, valore_finale FROM fune_storia ORDER BY giorno')
    expect(storia.rows.map((r) => r.giorno)).toEqual(['2026-01-10', '2026-01-11', '2026-01-12'])
    // dalle 18:00 alla mezzanotte sono 6 ore = una emivita esatta: 80 → 40
    expect(Number(storia.rows[0].valore_finale)).toBeCloseTo(40)
    // ogni giorno in più sono 24h = 4 emivite: /16 per giorno
    expect(Number(storia.rows[1].valore_finale)).toBeCloseTo(40 / 16)
    expect(Number(storia.rows[2].valore_finale)).toBeCloseTo(40 / 256)
  })

  it('non fa nulla se la fune non esiste ancora', async () => {
    const { client, cleanup } = await makeTestDb(); teardown = cleanup
    await client.executeMultiple(DDL)
    await assicuraStoria(client, Date.now())
    const storia = await client.execute('SELECT * FROM fune_storia')
    expect(storia.rows).toHaveLength(0)
  })
})
