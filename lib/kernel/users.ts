import type { Client } from '@libsql/client'
import { newId } from './ids'
import { hashPin } from './auth'
import { isValidDemographics, type DemographicsInput } from './enums'

export class NicknameTakenError extends Error {
  constructor(nickname: string) {
    super(`Nickname già in uso: ${nickname}`)
    this.name = 'NicknameTakenError'
  }
}

export class InvalidDemographicsError extends Error {
  constructor() {
    super('dati demografici non validi')
    this.name = 'InvalidDemographicsError'
  }
}

/** Nickname della sonda dell'health check del ciclo notturno (lib/ciclo/sonda.ts). */
export const NICKNAME_SONDA = 'hc_probe'
/** Nickname che la registrazione pubblica rifiuta; `createUser` li accetta (serve alla sonda). */
export const NICKNAME_RISERVATI: readonly string[] = [NICKNAME_SONDA]

export function nicknameRiservato(nickname: string): boolean {
  return NICKNAME_RISERVATI.includes(nickname.trim().toLowerCase())
}

export type NewUser = DemographicsInput & { nickname: string; pin: string }
export type UserRow = { id: string; nickname: string; pin_hash: string; pin_salt: string }

// Riconosce la violazione del vincolo UNIQUE sollevata da libSQL/SQLite.
function isUniqueViolation(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false
  const { code, message } = e as { code?: unknown; message?: unknown }
  return (typeof code === 'string' && code.startsWith('SQLITE_CONSTRAINT')) ||
    (typeof message === 'string' && message.includes('UNIQUE constraint failed'))
}

export async function createUser(client: Client, u: NewUser): Promise<{ id: string }> {
  if (!isValidDemographics(u)) throw new InvalidDemographicsError()

  const existing = await client.execute({
    sql: 'SELECT id FROM users WHERE nickname = ?',
    args: [u.nickname],
  })
  if (existing.rows.length > 0) throw new NicknameTakenError(u.nickname)

  const id = newId()
  const { hash, salt } = hashPin(u.pin)
  const now = Date.now()
  try {
    await client.execute({
      sql: `INSERT INTO users
            (id, nickname, pin_hash, pin_salt, sex, age_band, education, profession, consent_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [id, u.nickname, hash, salt, u.sex, u.ageBand, u.education, u.profession, now, now],
    })
  } catch (e) {
    // TOCTOU: una registrazione concorrente può superare il pre-check e fallire
    // sul vincolo UNIQUE del DB → stessa eccezione di dominio del percorso normale.
    if (isUniqueViolation(e)) throw new NicknameTakenError(u.nickname)
    throw e
  }
  return { id }
}

export async function getUserByNickname(client: Client, nickname: string): Promise<UserRow | null> {
  const res = await client.execute({
    sql: 'SELECT id, nickname, pin_hash, pin_salt FROM users WHERE nickname = ?',
    args: [nickname],
  })
  if (res.rows.length === 0) return null
  const r = res.rows[0]
  return {
    id: String(r.id),
    nickname: String(r.nickname),
    pin_hash: String(r.pin_hash),
    pin_salt: String(r.pin_salt),
  }
}
