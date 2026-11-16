import type { Client } from '@libsql/client'

/** `a` dell'ultimo ciclo registrato, o 0 se non ce ne sono. */
export async function ultimaFinestra(db: Client): Promise<number> {
  const r = await db.execute('SELECT MAX(a) AS a FROM cicli')
  return Number(r.rows[0]?.a ?? 0)
}

/**
 * Chiude la finestra `(da, a]` in `cicli`: la notte successiva (`--da auto`) parte da `a`. Va
 * chiamata solo a notte finita (digest consegnato e proposte applicate, o nessun ramo sopra
 * soglia): una notte interrotta prima lascia la finestra aperta e la notte dopo la rilegge.
 * Idempotente: una finestra già chiusa con gli stessi `da` e `a` non viene registrata due volte.
 * Rifiuta una finestra che finisce prima dell'ultima chiusa.
 */
export async function chiudiFinestra(
  db: Client, f: { da: number; a: number; esecutore: string }
): Promise<{ chiusa: boolean }> {
  if (!Number.isFinite(f.da) || !Number.isFinite(f.a) || f.a < f.da) {
    throw new Error(`Finestra non valida: da=${f.da}, a=${f.a}.`)
  }
  const gia = await db.execute({ sql: 'SELECT 1 FROM cicli WHERE da = ? AND a = ?', args: [f.da, f.a] })
  if (gia.rows.length > 0) return { chiusa: false }
  const ultima = await ultimaFinestra(db)
  if (f.a < ultima) throw new Error(`La finestra (${f.da}, ${f.a}] finisce prima dell'ultima chiusa (${ultima}).`)
  await db.execute({
    sql: 'INSERT INTO cicli (da, a, esecutore, eseguito_a) VALUES (?, ?, ?, ?)',
    args: [f.da, f.a, f.esecutore, Date.now()],
  })
  return { chiusa: true }
}
