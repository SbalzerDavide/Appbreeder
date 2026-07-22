'use server'
import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { db, N_MATTONELLE } from './db'

const MAX_TESTO = 560

export async function pubblica(testo: string): Promise<void> {
  const t = String(testo ?? '').trim().slice(0, MAX_TESTO)
  if (!t) return
  const c = await db()
  await c.execute({
    sql: 'INSERT INTO muro (id, testo, creato_a) VALUES (?, ?, ?)',
    args: [randomUUID(), t, Date.now()],
  })
  revalidatePath('/b/rosso')
}

export async function incrementa(): Promise<number> {
  const c = await db()
  await c.execute('UPDATE contatore SET valore = valore + 1 WHERE id = 1')
  const r = await c.execute('SELECT valore FROM contatore WHERE id = 1')
  revalidatePath('/b/rosso')
  return Number(r.rows[0]?.valore ?? 0)
}

export async function commuta(indice: number): Promise<void> {
  const i = Math.trunc(Number(indice))
  if (!Number.isFinite(i) || i < 0 || i >= N_MATTONELLE) return
  const c = await db()
  await c.execute({ sql: 'UPDATE mattonelle SET accesa = 1 - accesa WHERE indice = ?', args: [i] })
  revalidatePath('/b/rosso')
}
