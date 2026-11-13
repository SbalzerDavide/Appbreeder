import { hmacKey, toBase64Url } from './signed-token'

// Identificativo opaco dell'utente verso i semi: per utente (non per ramo),
// così i fork mantengono `mio`. Non espone mai lo user_id.
export async function autoreOpaco(userId: string): Promise<string> {
  const secret = process.env.SESSION_SECRET
  if (!secret) throw new Error('SESSION_SECRET non impostato')
  const data = new TextEncoder().encode(`autore:${userId}`)
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), data))
  return toBase64Url(sig).slice(0, 16)
}
