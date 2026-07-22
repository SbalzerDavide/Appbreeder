import { getDb } from '@/lib/kernel/db'
import { requireSession } from '@/lib/kernel/require-session'
import { listAliveBranches } from '@/lib/kernel/branches'
import { shuffleForUser } from '@/lib/kernel/lobby'
import { chooseBranch } from './actions'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const COLOR_MAP: Record<string, string> = {
  rosso: '#c0392b',
  blu: '#2980b9',
  verde: '#27ae60',
  giallo: '#f1c40f',
  viola: '#8e44ad',
}
const FALLBACK_COLOR = '#7f8c8d'

export default async function LobbyPage() {
  const session = await requireSession()
  const db = getDb()

  const branches = shuffleForUser(await listAliveBranches(db), session.user_id, (b) => b.id)

  return (
    <main style={{ maxWidth: 720, margin: '6vh auto', padding: 24 }}>
      <h1>Scegli</h1>
      <p>Entra in una delle versioni. Non ci sono descrizioni: scegli come preferisci.</p>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        {branches.map((b) => (
          <form action={chooseBranch} key={b.id}>
            <input type="hidden" name="branchId" value={b.id} />
            <button
              type="submit"
              style={{ width: 200, height: 220, cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center', justifyContent: 'center' }}
            >
              <span
                aria-hidden="true"
                style={{
                  display: 'block',
                  width: 20,
                  height: 20,
                  borderRadius: '50%',
                  backgroundColor: COLOR_MAP[b.id] ?? FALLBACK_COLOR,
                }}
              />
              <span style={{ display: 'block', fontWeight: 600 }}>{b.id}</span>
              <span style={{ display: 'block', opacity: 0.6 }}>gen {b.current_generation}</span>
              <span
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 120,
                  height: 60,
                  border: '1px dashed #999',
                  borderRadius: 4,
                  fontSize: 12,
                  opacity: 0.6,
                }}
              >
                anteprima
              </span>
            </button>
          </form>
        ))}
      </div>
    </main>
  )
}
