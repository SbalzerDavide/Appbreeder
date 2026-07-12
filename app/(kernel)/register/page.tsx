import { register } from './actions'
import { SEX, AGE_BANDS, EDUCATION, PROFESSION } from '@/lib/kernel/enums'

export const runtime = 'nodejs'

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ err?: string }>
}) {
  const sp = await searchParams
  return (
    <main style={{ maxWidth: 520, margin: '6vh auto', padding: 24 }}>
      <h1>Partecipa all&apos;esperimento</h1>
      {/* sp.err arriva già decodificato da Next: niente decodeURIComponent (con '%25' lancerebbe). */}
      {sp.err && <p style={{ color: 'crimson' }}>{sp.err}</p>}
      <form action={register} style={{ display: 'grid', gap: 12 }}>
        <label>Nickname<input name="nickname" required minLength={2} maxLength={24} /></label>
        <label>PIN<input name="pin" type="password" required minLength={4} maxLength={12} /></label>
        <label>Sesso
          <select name="sex" required defaultValue="">
            <option value="" disabled>—</option>
            {SEX.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label>Età
          <select name="ageBand" required defaultValue="">
            <option value="" disabled>—</option>
            {AGE_BANDS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label>Formazione
          <select name="education" required defaultValue="">
            <option value="" disabled>—</option>
            {EDUCATION.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label>Professione
          <select name="profession" required defaultValue="">
            <option value="" disabled>—</option>
            {PROFESSION.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label style={{ display: 'flex', gap: 8 }}>
          <input name="consent" type="checkbox" required />
          <span>Acconsento: i miei click e le mie sessioni alimentano un esperimento di evoluzione automatica dell&apos;app.</span>
        </label>
        <button type="submit">Entra</button>
      </form>
      <p style={{ marginTop: 16 }}>Già registrato? <a href="/login">Rientra</a></p>
    </main>
  )
}
