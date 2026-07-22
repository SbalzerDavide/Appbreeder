'use client'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { pubblica, incrementa, commuta } from './actions'
import styles from './seed.module.css'

// I tre geni interattivi. Compositore rende input e bottone come figli diretti
// di <main> (fragment): il selettore telemetrico del campo resta 'main > input'.
// Lo span dei caratteri rimasti (quando presente) e anch'esso figlio diretto di
// <main>, ma non e un input/button/div: non altera i selettori nth-of-type gia in uso.

const LIMITE_TESTO = 560

export function Compositore() {
  const [testo, setTesto] = useState('')
  const [scossa, setScossa] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const router = useRouter()
  const [, avvia] = useTransition()
  const restanti = LIMITE_TESTO - testo.length

  function invia() {
    const t = testo.trim()
    if (!t) {
      inputRef.current?.focus()
      setScossa(true)
      window.setTimeout(() => setScossa(false), 300)
      return
    }
    avvia(async () => {
      await pubblica(t)
      setTesto('')
      router.refresh()
    })
  }

  return (
    <>
      <input
        ref={inputRef}
        data-testid="seed-input"
        className={`${styles.campo}${scossa ? ` ${styles.scossa}` : ''}`}
        aria-label="campo"
        maxLength={LIMITE_TESTO}
        value={testo}
        onChange={(e) => setTesto(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            invia()
          }
        }}
      />
      {testo.length > 0 && (
        <span className={styles.restanti}>{restanti} caratteri rimasti</span>
      )}
      <button data-testid="seed-button" className={styles.bottone} aria-label="invia" onClick={invia}>
        +
      </button>
    </>
  )
}

export function Contatore({ valore }: { valore: number }) {
  const [mostrato, setMostrato] = useState(valore)
  const [, avvia] = useTransition()
  return (
    <button
      data-testid="seed-counter"
      className={styles.numero}
      aria-label="numero"
      onClick={() => avvia(async () => setMostrato(await incrementa()))}
    >
      {mostrato}
    </button>
  )
}

export function Mattonelle({ stati }: { stati: boolean[] }) {
  const [locali, setLocali] = useState(stati)
  const [, avvia] = useTransition()
  return (
    <div className={styles.mattonelle} aria-label="mattonelle">
      {locali.map((accesa, i) => (
        <button
          key={i}
          data-testid={`seed-tile-${i}`}
          aria-pressed={accesa}
          className={`${styles.mattonella}${accesa ? ` ${styles.accesa}` : ''}`}
          onClick={() => {
            setLocali((s) => s.map((v, j) => (j === i ? !v : v)))
            avvia(() => commuta(i))
          }}
        />
      ))}
    </div>
  )
}
