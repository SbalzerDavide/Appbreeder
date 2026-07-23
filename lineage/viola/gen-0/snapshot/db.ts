import { getBranchDb } from '@/lib/kernel/branch-db'
import type { Client } from '@libsql/client'
import { decadi, prossimaMezzanotte, chiaveGiorno } from './fisica'

// Schema del ramo, creato al primo accesso: il ramo possiede il proprio DB.
// `spinte` è margine sommerso: registrata da subito, non ancora mostrata.
export const DDL = `
CREATE TABLE IF NOT EXISTS fune (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  valore REAL NOT NULL,
  aggiornato_a INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS fune_storia (
  giorno TEXT PRIMARY KEY,
  valore_finale REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS spinte (
  id TEXT PRIMARY KEY,
  direzione INTEGER NOT NULL,
  creato_a INTEGER NOT NULL
);
`

let pronta: Promise<Client> | null = null

export function db(): Promise<Client> {
  if (!pronta) {
    pronta = (async () => {
      const c = getBranchDb('viola')
      await c.executeMultiple(DDL)
      await c.execute({
        sql: 'INSERT OR IGNORE INTO fune (id, valore, aggiornato_a) VALUES (1, 0, ?)',
        args: [Date.now()],
      })
      return c
    })().catch((e) => {
      pronta = null // non memorizzare il fallimento: il provisioning può arrivare dopo
      throw e
    })
  }
  return pronta
}

// Registra pigramente il valore di fine giornata per ogni mezzanotte passata
// dall'ultimo aggiornamento. Va chiamata PRIMA di scrivere una spinta, così
// aggiornato_a precede sempre le mezzanotti da ricostruire e il decadimento
// (deterministico) basta a calcolare ogni valore di confine.
export async function assicuraStoria(c: Client, adesso: number): Promise<void> {
  const r = await c.execute('SELECT valore, aggiornato_a FROM fune WHERE id = 1')
  if (r.rows.length === 0) return
  const valore = Number(r.rows[0].valore)
  const aggiornatoA = Number(r.rows[0].aggiornato_a)
  const righe: { sql: string; args: (string | number)[] }[] = []
  for (let confine = prossimaMezzanotte(aggiornatoA); confine <= adesso; confine = prossimaMezzanotte(confine)) {
    righe.push({
      sql: 'INSERT OR IGNORE INTO fune_storia (giorno, valore_finale) VALUES (?, ?)',
      args: [chiaveGiorno(confine - 1), decadi(valore, aggiornatoA, confine)],
    })
  }
  if (righe.length > 0) await c.batch(righe, 'write')
}
