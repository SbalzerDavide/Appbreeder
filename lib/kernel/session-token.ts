import { signToken, verifyToken } from './signed-token'

const SESSION_PURPOSE = 'experiment-loop-session'

function sessionSecret(): string | undefined {
  return process.env.SESSION_SECRET
}

export async function createSessionCookieValue(token: string): Promise<string> {
  const secret = sessionSecret()
  if (!secret) throw new Error('SESSION_SECRET non impostato')
  return signToken(secret, SESSION_PURPOSE, token)
}

export async function verifySessionCookieValue(value: string | null | undefined): Promise<string | null> {
  return verifyToken(sessionSecret(), SESSION_PURPOSE, value)
}
