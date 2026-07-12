import { redirect } from 'next/navigation'
import { getDb } from '@/lib/kernel/db'
import { requireSession } from '@/lib/kernel/require-session'
import { setSessionBranch } from '@/lib/kernel/sessions'
import { listAliveBranches } from '@/lib/kernel/branches'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export default async function Home() {
  const session = await requireSession()

  const db = getDb()
  const alive = await listAliveBranches(db)
  if (alive.length === 0) redirect('/invito')

  if (alive.length === 1) {
    const b = alive[0]
    await setSessionBranch(db, session.id, b.id, b.current_generation)
    redirect(`/b/${b.id}`)
  }

  redirect('/lobby')
}
