'use server'
import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { db, assicuraStoria } from './db'
import { decadi, spinta } from './fisica'

export async function spingi(direzione: number): Promise<number> {
  const c = await db()
  const adesso = Date.now()
  await assicuraStoria(c, adesso)
  const r = await c.execute('SELECT valore, aggiornato_a FROM fune WHERE id = 1')
  const riga = r.rows[0]
  // senza riga fune niente spinta né evento in `spinte`: db() la crea al primo accesso
  if (!riga) return 0
  const attuale = decadi(Number(riga.valore), Number(riga.aggiornato_a), adesso)
  const dir = Math.trunc(Number(direzione))
  if (dir !== 1 && dir !== -1) return attuale
  const nuovo = spinta(attuale, dir)
  await c.batch(
    [
      { sql: 'UPDATE fune SET valore = ?, aggiornato_a = ? WHERE id = 1', args: [nuovo, adesso] },
      { sql: 'INSERT INTO spinte (id, direzione, creato_a) VALUES (?, ?, ?)', args: [randomUUID(), dir, adesso] },
    ],
    'write'
  )
  revalidatePath('/b/viola')
  return nuovo
}
