import type { Client } from '@libsql/client'

export const LOGIN_MAX_ATTEMPTS = 5
export const LOGIN_WINDOW_MS = 15 * 60 * 1000
const STALE_AFTER_MS = 24 * 60 * 60 * 1000

function keyFor(nickname: string): string {
  return nickname.trim().toLocaleLowerCase('it-IT')
}

export async function consumeLoginAttempt(
  client: Client, nickname: string, now = Date.now()
): Promise<boolean> {
  await client.execute({
    sql: 'DELETE FROM login_attempts WHERE updated_at < ?',
    args: [now - STALE_AFTER_MS],
  })

  const windowCutoff = now - LOGIN_WINDOW_MS
  const result = await client.execute({
    sql: `INSERT INTO login_attempts
            (nickname, attempts, window_started_at, blocked_until, updated_at)
          VALUES (?, 1, ?, NULL, ?)
          ON CONFLICT(nickname) DO UPDATE SET
            attempts = CASE
              WHEN login_attempts.window_started_at <= ? THEN 1
              ELSE login_attempts.attempts + 1
            END,
            window_started_at = CASE
              WHEN login_attempts.window_started_at <= ? THEN excluded.window_started_at
              ELSE login_attempts.window_started_at
            END,
            blocked_until = CASE
              WHEN login_attempts.blocked_until > ? THEN login_attempts.blocked_until
              WHEN login_attempts.window_started_at <= ? THEN NULL
              WHEN login_attempts.attempts + 1 > ? THEN login_attempts.window_started_at + ?
              ELSE NULL
            END,
            updated_at = excluded.updated_at
          RETURNING attempts, blocked_until`,
    args: [
      keyFor(nickname), now, now,
      windowCutoff, windowCutoff, now, windowCutoff,
      LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS,
    ],
  })

  const row = result.rows[0]
  return Number(row.attempts) <= LOGIN_MAX_ATTEMPTS && row.blocked_until === null
}

export async function clearLoginAttempts(client: Client, nickname: string): Promise<void> {
  await client.execute({
    sql: 'DELETE FROM login_attempts WHERE nickname = ?',
    args: [keyFor(nickname)],
  })
}
