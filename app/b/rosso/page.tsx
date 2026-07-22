import styles from './seed.module.css'
import { db } from './db'
import { Compositore, Contatore, Mattonelle } from './interattivi'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function ora(ts: number): string {
  return new Date(ts).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
}

export default async function Seme() {
  const c = await db()
  const [muro, contatore, mattonelle] = await Promise.all([
    c.execute('SELECT testo, creato_a FROM muro ORDER BY creato_a DESC, id DESC LIMIT 50'),
    c.execute('SELECT valore FROM contatore WHERE id = 1'),
    c.execute('SELECT accesa FROM mattonelle ORDER BY indice'),
  ])
  return (
    <main className={styles.pagina}>
      <Compositore />
      {muro.rows.length > 0 && (
        <ul className={styles.muro} aria-label="muro">
          {muro.rows.map((r, i) => (
            <li key={i} className={styles.voce}>
              <span>{String(r.testo)}</span>
              <span className={styles.quando}>{ora(Number(r.creato_a))}</span>
            </li>
          ))}
        </ul>
      )}
      <Contatore valore={Number(contatore.rows[0]?.valore ?? 0)} />
      <div className={styles.distanza} aria-hidden="true" />
      <Mattonelle stati={mattonelle.rows.map((r) => Number(r.accesa) === 1)} />
    </main>
  )
}
