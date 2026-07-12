import { getDb } from '@/lib/kernel/db'
import { readSessionCookie } from '@/lib/kernel/session-cookie'
import { getSession, touchSession } from '@/lib/kernel/sessions'
import { insertEvents } from '@/lib/kernel/telemetry'

export const runtime = 'nodejs'

// Cap anti-abuso: un singolo batch non può superare questa dimensione (eccedenza ignorata).
const MAX_BATCH = 100

export async function POST(req: Request) {
  const token = await readSessionCookie()
  if (!token) return new Response(null, { status: 204 }) // niente sessione: silenzioso

  const db = getDb()
  const session = await getSession(db, token)
  if (!session) return new Response(null, { status: 204 })

  let body: unknown
  try { body = await req.json() } catch { return new Response(null, { status: 400 }) }
  const events: unknown[] = (typeof body === 'object' && body !== null && Array.isArray((body as { events?: unknown }).events))
    ? (body as { events: unknown[] }).events.slice(0, MAX_BATCH)
    : []

  await insertEvents(db, {
    sessionId: session.id,
    userId: session.user_id,
    branchId: session.branch_id,
    generation: session.generation,
  }, events)

  // session.id è l'hash del token (contratto di getSession): touchSession non ri-hasha.
  await touchSession(db, session.id)
  return new Response(null, { status: 204 })
}
