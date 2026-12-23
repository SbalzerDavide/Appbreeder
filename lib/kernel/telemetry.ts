import type { Client } from '@libsql/client'
import { newId } from './ids'
import { branchIdFromPath } from './branch-path'
import { getBranch } from './branches'

export const EVENT_TYPES = ['pageview', 'click', 'input', 'scroll', 'heartbeat', 'error', 'drag', 'invio', 'pausa'] as const
/** Tipi dell'uso (trascinamenti, invii, esitazioni): mai testo. */
const TIPI_SENZA_TESTO = new Set(['drag', 'invio', 'pausa'])
export type EventType = (typeof EVENT_TYPES)[number]

export type RawEvent = {
  type: string
  selector?: string
  text?: string | null
  len?: number
  x?: number
  y?: number
  path?: string
  meta?: Record<string, unknown>
  /** Timestamp lato client (Date.now() alla cattura). */
  t?: number
  /** Contatore monotono per page-load: ordina gli eventi dentro un batch. */
  seq?: number
}

export type EventContext = {
  sessionId: string
  userId: string
  branchId: string | null
  generation: number | null
}

export type SessionEventContext = Pick<EventContext, 'sessionId' | 'userId'>

const MAX_TEXT = 120
// Testo digitato: tetto più alto, perché i semi possono ammettere voci lunghe (allineato al cliente).
const MAX_INPUT_TEXT = 2000
// Limite superiore per meta.len: valori oltre questa soglia sono assurdi e vengono bloccati qui.
const MAX_LEN = 10_000
// Meta serializzato oltre questa soglia viene scartato (tenendo solo len per gli input).
const MAX_META_JSON = 1024
// client_ts plausibile: non nel passato remoto né oltre l'anno 2100.
const MIN_CLIENT_TS = 1_000_000_000_000 // 2001
const MAX_CLIENT_TS = 4_102_444_800_000 // 2100
// seq oltre questa soglia è assurdo (nessuna pagina genera 10M eventi).
const MAX_SEQ = 10_000_000

/**
 * Le chiavi di `meta` che lo script del kernel usa per l'uso, con la loro regola: un valore che non
 * la rispetta si toglie (le altre chiavi restano, sotto il tetto di MAX_META_JSON).
 */
const intero = (min: number, max: number) => (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && Math.trunc(v) >= min && Math.trunc(v) <= max ? Math.trunc(v) : undefined
const REGOLE_META: Record<string, (v: unknown) => unknown> = {
  v: (v) => (typeof v === 'string' && /^[0-9a-f]{1,16}$/.test(v) ? v : undefined),
  w: intero(1, 20_000), h: intero(1, 20_000), sw: intero(1, 20_000),
  touch: (v) => (typeof v === 'boolean' ? v : undefined),
  x2: intero(-100_000, 100_000), y2: intero(-100_000, 100_000),
  ms: intero(0, 86_400_000),
  come: (v) => (v === 'svuotato' || v === 'salvato' ? v : undefined),
}

function asNumber(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : undefined
}

function asString(v: unknown, max: number): string | undefined {
  return typeof v === 'string' ? v.slice(0, max) : undefined
}

export function validateEvent(input: unknown): RawEvent | null {
  if (typeof input !== 'object' || input === null) return null
  const o = input as Record<string, unknown>
  const type = o.type
  if (typeof type !== 'string' || !(EVENT_TYPES as readonly string[]).includes(type)) return null

  const ev: RawEvent = { type }
  const selector = asString(o.selector, 300)
  if (selector) ev.selector = selector
  const path = asString(o.path, 300)
  if (path) ev.path = path
  const x = asNumber(o.x); if (x !== undefined) ev.x = x
  const y = asNumber(o.y); if (y !== undefined) ev.y = y

  // Timestamp/sequenza lato client: interi non negativi, valori assurdi scartati.
  const t = asNumber(o.t)
  if (t !== undefined && t >= MIN_CLIENT_TS && t <= MAX_CLIENT_TS) ev.t = t
  const seq = asNumber(o.seq)
  if (seq !== undefined && seq >= 0 && seq <= MAX_SEQ) ev.seq = seq

  let meta = (typeof o.meta === 'object' && o.meta !== null) ? { ...(o.meta as Record<string, unknown>) } : {}
  // Il testo vive solo nella colonna text: un eventuale duplicato in meta viene scartato.
  delete meta.text
  for (const [k, regola] of Object.entries(REGOLE_META)) {
    if (!(k in meta)) continue
    const v = regola(meta[k])
    if (v === undefined) delete meta[k]; else meta[k] = v
  }

  if (type === 'input') {
    // Testo digitato (valore del campo al momento dell'evento) + lunghezza reale del valore.
    const text = asString(o.text, MAX_INPUT_TEXT)
    const len = asNumber(o.len) ?? (typeof o.text === 'string' ? o.text.length : undefined)
    const normalizedLen = len === undefined ? 0 : Math.min(Math.max(0, len), MAX_LEN)
    ev.len = normalizedLen
    meta.len = normalizedLen
    ev.text = text ? text : null
  } else if (TIPI_SENZA_TESTO.has(type)) {
    // Uso: nessun testo; per l'invio, la lunghezza della bozza inviata.
    if ('len' in meta) {
      const len = intero(0, MAX_LEN)(meta.len)
      if (len === undefined) delete meta.len; else meta.len = len
    }
  } else {
    // Testo dell'elemento cliccato, messaggio d'errore, profondità di scroll.
    const text = asString(o.text, MAX_TEXT)
    if (text) ev.text = text
  }

  // Cap anti-abuso: meta serializzato oltre MAX_META_JSON viene scartato in blocco
  // (per gli input si conserva il solo meta.len, che è sempre piccolo e serve al contratto).
  try {
    if (JSON.stringify(meta).length > MAX_META_JSON) {
      meta = type === 'input' ? { len: meta.len } : {}
    }
  } catch {
    meta = type === 'input' ? { len: meta.len } : {}
  }

  if (Object.keys(meta).length > 0) ev.meta = meta
  return ev
}

export async function insertEvents(
  client: Client, ctx: EventContext, events: unknown[]
): Promise<number> {
  const valid = events.map(validateEvent).filter((e): e is RawEvent => e !== null)
  if (valid.length === 0) return 0
  const now = Date.now()
  await client.batch(
    valid.map((e) => ({
      sql: `INSERT INTO events
            (id, session_id, user_id, branch_id, generation, type, selector, text, x, y, path, meta, client_ts, seq, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        newId(), ctx.sessionId, ctx.userId, ctx.branchId, ctx.generation,
        e.type, e.selector ?? null, e.text ?? null,
        e.x ?? null, e.y ?? null, e.path ?? null,
        e.meta ? JSON.stringify(e.meta) : null,
        e.t ?? null, e.seq ?? null, now,
      ],
    })),
    'write'
  )
  return valid.length
}

export async function insertAttributedEvents(
  client: Client, session: SessionEventContext, events: unknown[]
): Promise<number> {
  const valid = events.map(validateEvent).filter((event): event is RawEvent => event !== null)
  const groups = new Map<string | null, RawEvent[]>()
  for (const event of valid) {
    const branchId = branchIdFromPath(event.path)
    const group = groups.get(branchId) ?? []
    group.push(event)
    groups.set(branchId, group)
  }

  let inserted = 0
  for (const [requestedBranchId, group] of groups) {
    const branch = requestedBranchId ? await getBranch(client, requestedBranchId) : null
    const alive = branch?.status === 'alive' ? branch : null
    inserted += await insertEvents(client, {
      ...session,
      branchId: alive?.id ?? null,
      generation: alive?.current_generation ?? null,
    }, group)
  }
  return inserted
}
