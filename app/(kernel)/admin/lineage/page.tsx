import { getDb } from '@/lib/kernel/db'
import { listGenerations } from '@/lib/kernel/generations'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export default async function LineagePage() {
  const gens = await listGenerations(getDb())
  return (
    <main style={{ maxWidth: 900, margin: '4vh auto', padding: 24 }}>
      <h1>Registro delle generazioni</h1>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            {['Ramo', 'Gen', 'Modello', 'Stato', 'Changelog', 'Creato', 'Deploy'].map((h) => (
              <th key={h} style={{ textAlign: 'left', borderBottom: '1px solid #999', padding: 6 }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {gens.map((g) => (
            <tr key={g.id}>
              <td style={{ padding: 6 }}>{g.branch_id}</td>
              <td style={{ padding: 6 }}>{g.number}</td>
              <td style={{ padding: 6 }}>{g.model}</td>
              <td style={{ padding: 6 }}>{g.status}</td>
              <td style={{ padding: 6 }}>{g.changelog}</td>
              <td style={{ padding: 6 }}>{new Date(g.created_at).toLocaleDateString('it-IT')}</td>
              <td style={{ padding: 6 }}>{g.deploy_url ? <a href={g.deploy_url}>apri</a> : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  )
}
