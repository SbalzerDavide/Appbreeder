import { login } from './actions'

export const runtime = 'nodejs'

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ err?: string }>
}) {
  const sp = await searchParams
  return (
    <main style={{ maxWidth: 420, margin: '10vh auto', padding: 24 }}>
      <h1>Rientra</h1>
      {/* sp.err arriva già decodificato da Next: niente decodeURIComponent (con '%25' lancerebbe). */}
      {sp.err && <p style={{ color: 'crimson' }}>{sp.err}</p>}
      <form action={login} style={{ display: 'grid', gap: 12 }}>
        <label>Nickname<input name="nickname" required minLength={2} maxLength={24} /></label>
        <label>PIN<input name="pin" type="password" required minLength={4} maxLength={12} /></label>
        <button type="submit">Entra</button>
      </form>
    </main>
  )
}
