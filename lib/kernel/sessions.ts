import { createHash } from 'node:crypto'
import type { Client } from '@libsql/client'
import { newToken } from './ids'

export type SessionRow = {
  id: string
  user_id: string
  branch_id: string | null
  generation: number | null
}

// SICUREZZA: il token bearer del cookie non viene mai memorizzato in chiaro.
// Nel DB (sessions.id, e per copia events.session_id) finisce solo il suo hash SHA-256:
// un dump del DB non permette di forgiare cookie validi.
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/**
 * Crea la sessione e ritorna il token GREZZO (da mettere nel cookie).
 * Nella riga viene salvato solo hashToken(token).
 */
export async function createSession(client: Client, userId: string): Promise<string> {
  const token = newToken()
  const now = Date.now()
  await client.execute({
    sql: `INSERT INTO sessions (id, user_id, branch_id, generation, started_at, last_seen_at)
          VALUES (?, ?, NULL, NULL, ?, ?)`,
    args: [hashToken(token), userId, now, now],
  })
  return token
}

/**
 * Riceve il token GREZZO dal cookie e lo hasha prima della lookup.
 * La riga ritornata ha quindi id = hash del token, mai il token stesso.
 */
export async function getSession(client: Client, token: string): Promise<SessionRow | null> {
  const res = await client.execute({
    sql: 'SELECT id, user_id, branch_id, generation FROM sessions WHERE id = ?',
    args: [hashToken(token)],
  })
  if (res.rows.length === 0) return null
  const r = res.rows[0]
  return {
    id: String(r.id),
    user_id: String(r.user_id),
    branch_id: r.branch_id === null ? null : String(r.branch_id),
    generation: r.generation === null ? null : Number(r.generation),
  }
}

/** Riceve l'id GIÀ HASHATO (SessionRow.id da getSession/requireSession): non ri-hasha. */
export async function touchSession(client: Client, sessionId: string): Promise<void> {
  await client.execute({
    sql: 'UPDATE sessions SET last_seen_at = ? WHERE id = ?',
    args: [Date.now(), sessionId],
  })
}

/** Riceve l'id GIÀ HASHATO (SessionRow.id da getSession/requireSession): non ri-hasha. */
export async function setSessionBranch(
  client: Client, sessionId: string, branchId: string, generation: number
): Promise<void> {
  await client.execute({
    sql: 'UPDATE sessions SET branch_id = ?, generation = ? WHERE id = ?',
    args: [branchId, generation, sessionId],
  })
}
