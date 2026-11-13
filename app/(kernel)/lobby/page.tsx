import { getDb } from '@/lib/kernel/db'
import { requireSession } from '@/lib/kernel/require-session'
import { listAliveBranches } from '@/lib/kernel/branches'
import { shuffleForUser } from '@/lib/kernel/lobby'
import { percorsoAnteprima } from '@/lib/kernel/semi/anteprima'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const COLOR_MAP: Record<string, string> = {
  rosso: '#c0392b',
  blu: '#2980b9',
  verde: '#27ae60',
  giallo: '#f1c40f',
  viola: '#8e44ad',
  arancio: '#e67e22',
  azzurro: '#5dade2',
  rosa: '#e91e8c',
  grigio: '#95a5a6',
  marrone: '#8d6e63',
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
          <a
            href={`/b/${b.id}`}
            key={b.id}
            style={{ width: 200, height: 220, cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center', justifyContent: 'center', border: '1px solid #999', borderRadius: 4, color: 'inherit', textDecoration: 'none' }}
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
            {percorsoAnteprima(b.id, b.current_generation) !== null ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/anteprima/${b.id}?g=${b.current_generation}`}
                alt=""
                style={{ width: 120, height: 60, objectFit: 'cover', border: '1px solid #999', borderRadius: 4 }}
              />
            ) : (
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
            )}
          </a>
        ))}
      </div>
    </main>
  )
}
