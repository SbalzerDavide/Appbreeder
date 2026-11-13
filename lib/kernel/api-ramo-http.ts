import { NextResponse } from 'next/server'
import { getDb } from './db'
import { readSessionCookie } from './session-cookie'
import { getSession } from './sessions'
import { gestisciApiRamo, type RichiestaRamo } from './api-ramo'

// Adattatore comune delle route: sessione dal cookie (userId null se assente → 401),
// corpo JSON (null se mancante/malformato → 400 dal gestore).
export async function rispondiRamo(
  req: Request,
  r: Omit<RichiestaRamo, 'userId' | 'corpo' | 'query' | 'metodo'> & { metodo: string },
): Promise<NextResponse> {
  const db = getDb()
  const token = await readSessionCookie()
  const sessione = token ? await getSession(db, token) : null
  let corpo: unknown = null
  if (req.method !== 'GET') { try { corpo = await req.json() } catch { corpo = null } }
  const out = await gestisciApiRamo(db, {
    ...r,
    metodo: r.metodo as RichiestaRamo['metodo'],
    corpo,
    query: new URL(req.url).searchParams,
    userId: sessione?.user_id ?? null,
  })
  return NextResponse.json(out.corpo, { status: out.stato })
}
