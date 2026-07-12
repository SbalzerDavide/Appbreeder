'use client'
import { useEffect, useRef, useState } from 'react'
import styles from './seed.module.css'

const STORAGE_KEY = 'rosso.entries'
const DRAFT_KEY = 'rosso.draft'
const POS_KEY = 'rosso.pos'

type Entry = { id: string; text: string; ts: number; done?: boolean }

function formatTs(ts: number) {
  const d = new Date(ts)
  const now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  if (sameDay) {
    return d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
  }
  return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })
}

export default function Seed() {
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const dragging = useRef(false)
  const [value, setValue] = useState('')
  const [entries, setEntries] = useState<Entry[]>([])
  const [hydrated, setHydrated] = useState(false)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [nudge, setNudge] = useState(false)
  const [justAddedId, setJustAddedId] = useState<string | null>(null)
  const [tapped, setTapped] = useState(false)

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (raw) setEntries(JSON.parse(raw))
    } catch {}
    try {
      const draft = window.localStorage.getItem(DRAFT_KEY)
      if (draft) setValue(draft)
    } catch {}
    try {
      const rawPos = window.localStorage.getItem(POS_KEY)
      if (rawPos) {
        const parsed = JSON.parse(rawPos)
        if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
          setPos(parsed)
        }
      }
    } catch {}
    setHydrated(true)
  }, [])

  useEffect(() => {
    if (!hydrated) return
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
    } catch {}
  }, [entries, hydrated])

  useEffect(() => {
    if (!hydrated) return
    try {
      if (value) window.localStorage.setItem(DRAFT_KEY, value)
      else window.localStorage.removeItem(DRAFT_KEY)
    } catch {}
  }, [value, hydrated])

  useEffect(() => {
    if (!hydrated) return
    try {
      window.localStorage.setItem(POS_KEY, JSON.stringify(pos))
    } catch {}
  }, [pos, hydrated])

  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value, hydrated])

  function addEntry() {
    const text = value.trim()
    if (!text) {
      inputRef.current?.focus()
      setNudge(true)
      window.setTimeout(() => setNudge(false), 300)
      return
    }
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    setEntries((prev) => [{ id, text, ts: Date.now(), done: false }, ...prev])
    setValue('')
    setJustAddedId(id)
    window.setTimeout(() => {
      setJustAddedId((current) => (current === id ? null : current))
    }, 500)
  }

  function toggleEntry(id: string) {
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, done: !e.done } : e)))
  }

  function tapSquare() {
    setTapped(true)
    window.setTimeout(() => setTapped(false), 220)
  }

  return (
    <main className={styles.wrap}>
      <button
        data-testid="seed-button"
        className={styles.btn}
        aria-label="aggiungi"
        onClick={addEntry}
      >
        +
      </button>
      <textarea
        ref={inputRef}
        data-testid="seed-input"
        className={`${styles.field}${nudge ? ` ${styles.nudge}` : ''}`}
        aria-label="campo"
        placeholder="scrivi qualcosa... (shift+invio per andare a capo)"
        rows={1}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            addEntry()
          }
        }}
      />
      <div
        data-testid="seed-draggable"
        className={`${styles.drag}${tapped ? ` ${styles.tapped}` : ''}`}
        style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }}
        onPointerDown={(e) => { dragging.current = true; (e.target as Element).setPointerCapture(e.pointerId) }}
        onPointerMove={(e) => { if (dragging.current) setPos((p) => ({ x: p.x + e.movementX, y: p.y + e.movementY })) }}
        onPointerUp={() => { dragging.current = false }}
        onClick={tapSquare}
      />
      {entries.length > 0 && (
        <ul className={styles.list} aria-label="voci salvate">
          {entries.map((entry) => (
            <li
              key={entry.id}
              role="button"
              tabIndex={0}
              aria-pressed={!!entry.done}
              className={`${styles.item}${entry.id === justAddedId ? ` ${styles.justAdded}` : ''}${entry.done ? ` ${styles.itemDone}` : ''}`}
              onClick={() => toggleEntry(entry.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  toggleEntry(entry.id)
                }
              }}
            >
              {entry.text}
              <span className={styles.meta}>{formatTs(entry.ts)}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
