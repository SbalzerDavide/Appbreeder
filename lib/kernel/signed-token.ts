const VERSION = 'v1'

export function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null
  try {
    const padded = value.replaceAll('-', '+').replaceAll('_', '/')
      .padEnd(Math.ceil(value.length / 4) * 4, '=')
    const binary = atob(padded)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}

export async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  )
}

export async function signToken(secret: string, purpose: string, value: string): Promise<string> {
  if (!secret) throw new Error(`Segreto mancante per ${purpose}`)
  if (!value || value.includes('.')) throw new Error('Valore token non valido')
  const body = `${VERSION}.${value}`
  const data = new TextEncoder().encode(`${purpose}:${body}`)
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), data))
  return `${body}.${toBase64Url(signature)}`
}

export async function verifyToken(
  secret: string | undefined, purpose: string, token: string | null | undefined
): Promise<string | null> {
  if (!secret || !token) return null
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== VERSION || !parts[1]) return null
  const signature = fromBase64Url(parts[2])
  if (!signature) return null
  try {
    const body = `${parts[0]}.${parts[1]}`
    const data = new TextEncoder().encode(`${purpose}:${body}`)
    const valid = await crypto.subtle.verify('HMAC', await hmacKey(secret), signature, data)
    return valid ? parts[1] : null
  } catch {
    return null
  }
}
