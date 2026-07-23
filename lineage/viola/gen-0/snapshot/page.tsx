import styles from './seed.module.css'
import { db, assicuraStoria } from './db'
import { decadi, percento } from './fisica'
import { Zone } from './interattivi'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export default async function Seme() {
  const c = await db()
  const adesso = Date.now()
  await assicuraStoria(c, adesso)
  const [fune, storia] = await Promise.all([
    c.execute('SELECT valore, aggiornato_a FROM fune WHERE id = 1'),
    c.execute('SELECT giorno, valore_finale FROM fune_storia ORDER BY giorno DESC LIMIT 60'),
  ])
  const valore = decadi(
    Number(fune.rows[0]?.valore ?? 0),
    Number(fune.rows[0]?.aggiornato_a ?? adesso),
    adesso
  )
  return (
    <main className={styles.pagina}>
      <Zone valoreIniziale={valore} />
      <div className={styles.distanza} aria-hidden="true" />
      {storia.rows.length > 0 && (
        <ol className={styles.striscia} aria-label="striscia dei giorni">
          {storia.rows.map((r, i) => (
            <li key={String(r.giorno)} data-testid={`seed-giorno-${i}`} className={styles.giorno}>
              <span className={styles.punto} style={{ left: percento(Number(r.valore_finale)) }} />
            </li>
          ))}
        </ol>
      )}
    </main>
  )
}
