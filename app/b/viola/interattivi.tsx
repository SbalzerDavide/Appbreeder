'use client'
import { useState, useTransition } from 'react'
import { spingi } from './actions'
import { LIMITE, PASSO, percento } from './fisica'
import styles from './seed.module.css'

// Il gene interattivo: due zone senza etichetta ai lati e l'ago sulla traccia.
// Aggiornamento ottimistico locale, poi la verità arriva dal server (come nel rosso).

export function Zone({ valoreIniziale }: { valoreIniziale: number }) {
  const [valore, setValore] = useState(valoreIniziale)
  const [, avvia] = useTransition()

  function tira(direzione: -1 | 1) {
    setValore((v) => Math.max(-LIMITE, Math.min(LIMITE, v + direzione * PASSO)))
    avvia(async () => setValore(await spingi(direzione)))
  }

  return (
    <div className={styles.fune}>
      <button
        data-testid="seed-zona-sinistra"
        aria-label="sinistra"
        className={styles.zona}
        onClick={() => tira(-1)}
      />
      <div className={styles.traccia}>
        <span
          data-testid="seed-ago"
          aria-label="ago"
          className={styles.ago}
          style={{ left: percento(valore) }}
        />
      </div>
      <button
        data-testid="seed-zona-destra"
        aria-label="destra"
        className={styles.zona}
        onClick={() => tira(1)}
      />
    </div>
  )
}
