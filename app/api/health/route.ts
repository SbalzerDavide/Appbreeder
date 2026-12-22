export const runtime = 'nodejs'

/** `esperimento`: quello che il server serve (ESPERIMENTO), se c'è; il pre-flight lo confronta col .env. */
export async function GET() {
  const esperimento = (process.env.ESPERIMENTO ?? '').trim()
  return Response.json(esperimento ? { ok: true, esperimento } : { ok: true })
}
