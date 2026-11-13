import { redirect } from 'next/navigation'
import { getDb } from '@/lib/kernel/db'
import { requireSession } from '@/lib/kernel/require-session'
import { getBranch } from '@/lib/kernel/branches'
import { setSessionBranch } from '@/lib/kernel/sessions'
import { autoreOpaco } from '@/lib/kernel/autore'
import { costruisciCsp } from '@/lib/kernel/semi/csp'
import { caricaLibrerie } from '@/lib/kernel/semi/librerie'
import { idValido } from '@/lib/kernel/semi/percorsi'
import { iniettaKernel, leggiSeme } from '@/lib/kernel/semi/servi-ramo'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params
  const session = await requireSession()
  if (!idValido(id)) redirect('/lobby')
  const db = getDb()
  const branch = await getBranch(db, id)
  if (!branch || branch.status !== 'alive') redirect('/lobby')

  if (session.branch_id !== id || session.generation !== branch.current_generation) {
    await setSessionBranch(db, session.id, id, branch.current_generation)
  }

  const html = await leggiSeme(id)
  if (html === null) return new Response('Seme non trovato', { status: 404 })

  const body = iniettaKernel(html, { ramo: id, io: await autoreOpaco(session.user_id) })
  return new Response(body, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': costruisciCsp(caricaLibrerie()),
      'Cache-Control': 'no-store',
    },
  })
}
