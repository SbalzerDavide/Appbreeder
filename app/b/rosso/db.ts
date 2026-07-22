import { getBranchDb } from '@/lib/kernel/branch-db'
import type { Client } from '@libsql/client'

// Schema del ramo, creato al primo accesso: il ramo possiede il proprio DB.
const DDL = `
CREATE TABLE IF NOT EXISTS muro (
  id TEXT PRIMARY KEY,
  testo TEXT NOT NULL,
  creato_a INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS contatore (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  valore INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mattonelle (
  indice INTEGER PRIMARY KEY,
  accesa INTEGER NOT NULL DEFAULT 0
);
`

export const N_MATTONELLE = 30

let pronta: Promise<Client> | null = null

export function db(): Promise<Client> {
  if (!pronta) {
    pronta = (async () => {
      const c = getBranchDb('rosso')
      await c.executeMultiple(DDL)
      await c.execute('INSERT OR IGNORE INTO contatore (id, valore) VALUES (1, 0)')
      await c.batch(
        Array.from({ length: N_MATTONELLE }, (_, i) => ({
          sql: 'INSERT OR IGNORE INTO mattonelle (indice, accesa) VALUES (?, 0)',
          args: [i],
        })),
        'write'
      )
      return c
    })().catch((e) => {
      pronta = null // non memorizzare il fallimento: il provisioning può arrivare dopo
      throw e
    })
  }
  return pronta
}
