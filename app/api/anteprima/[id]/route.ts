import fs from 'node:fs'
import { getDb } from '@/lib/kernel/db'
import { readSessionCookie } from '@/lib/kernel/session-cookie'
import { getSession } from '@/lib/kernel/sessions'
import { getBranch } from '@/lib/kernel/branches'
import { percorsoAnteprima } from '@/lib/kernel/semi/anteprima'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const token = await readSessionCookie()
  const db = getDb()
  const session = token ? await getSession(db, token) : null
  if (!session) return new Response('Unauthorized', { status: 401 })

  const { id } = await params
  const branch = await getBranch(db, id)
  if (!branch) return new Response('Not found', { status: 404 })

  const g = new URL(req.url).searchParams.get('g')
  const gen = g !== null && /^\d+$/.test(g) ? Number(g) : branch.current_generation
  const file = percorsoAnteprima(id, gen)
  if (!file) return new Response('Not found', { status: 404 })

  return new Response(new Uint8Array(fs.readFileSync(file)), {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=60' },
  })
}
