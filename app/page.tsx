import { redirect } from 'next/navigation'
import { getDb } from '@/lib/kernel/db'
import { requireSession } from '@/lib/kernel/require-session'
import { setSessionBranch } from '@/lib/kernel/sessions'
import { listAliveBranches } from '@/lib/kernel/branches'
import { destinazioneHome } from '@/lib/kernel/home'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export default async function Home() {
  const session = await requireSession()

  const db = getDb()
  const alive = await listAliveBranches(db)
  const dest = destinazioneHome(alive)

  if (dest.tipo === 'vuoto') {
    return (
      <main>
        <h1>Nessun ramo piantato</h1>
        <p>Pianta un seme con <code>npm run semina</code>.</p>
      </main>
    )
  }

  if (dest.tipo === 'ramo') {
    await setSessionBranch(db, session.id, dest.id, alive[0].current_generation)
    redirect(`/b/${dest.id}`)
  }

  redirect('/lobby')
}
