import type { Client } from '@libsql/client'

/** `a` dell'ultimo ciclo registrato, o 0 se non ce ne sono. */
export async function ultimaFinestra(db: Client): Promise<number> {
  const r = await db.execute('SELECT MAX(a) AS a FROM cicli')
  return Number(r.rows[0]?.a ?? 0)
}

export async function chiudiFinestra(
  db: Client, f: { da: number; a: number; esecutore: string }
): Promise<void> {
  await db.execute({
    sql: 'INSERT INTO cicli (da, a, esecutore, eseguito_a) VALUES (?, ?, ?, ?)',
    args: [f.da, f.a, f.esecutore, Date.now()],
  })
}
