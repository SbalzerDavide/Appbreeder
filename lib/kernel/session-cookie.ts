import { cookies } from 'next/headers'
import { SESSION_COOKIE } from './cookie-names'

// Re-export per compatibilità con gli import esistenti lato server.
export { SESSION_COOKIE }
const MAX_AGE = 60 * 60 * 24 * 365

export async function setSessionCookie(token: string): Promise<void> {
  const c = await cookies()
  c.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: MAX_AGE,
  })
}

export async function readSessionCookie(): Promise<string | null> {
  const c = await cookies()
  return c.get(SESSION_COOKIE)?.value ?? null
}

export async function clearSessionCookie(): Promise<void> {
  const c = await cookies()
  c.delete(SESSION_COOKIE)
}
