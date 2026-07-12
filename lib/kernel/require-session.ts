import { redirect } from 'next/navigation'
import { getDb } from './db'
import { readSessionCookie } from './session-cookie'
import { getSession, type SessionRow } from './sessions'

/**
 * Guardia di autenticazione condivisa: legge il cookie di sessione,
 * verifica la sessione sul DB e ritorna la riga; altrimenti
 * reindirizza a /invito (redirect() di Next lancia, quindi non ritorna).
 */
export async function requireSession(): Promise<SessionRow> {
  const token = await readSessionCookie()
  if (!token) redirect('/invito')

  const db = getDb()
  const session = await getSession(db, token)
  if (!session) redirect('/invito')

  return session
}
