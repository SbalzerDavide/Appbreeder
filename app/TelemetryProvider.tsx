'use client'
import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { buildSelector, clickTextTarget, isProtectedInput, throttle } from '@/lib/kernel/telemetry-client'

type Ev = {
  type: string; selector?: string; text?: string; len?: number
  x?: number; y?: number; path?: string; t?: number; seq?: number
}

export default function TelemetryProvider() {
  const pathname = usePathname()
  const pushRef = useRef<((e: Ev) => void) | null>(null)

  useEffect(() => {
    let queue: Ev[] = []
    // Contatore monotono per page-load: con t (timestamp di cattura) permette di
    // ricostruire l'ordine reale degli eventi dentro un batch flushato in blocco.
    let seq = 0
    const path = () => window.location.pathname

    const flush = () => {
      if (queue.length === 0) return
      const payload = JSON.stringify({ events: queue })
      queue = []
      const blob = new Blob([payload], { type: 'application/json' })
      if (navigator.sendBeacon) navigator.sendBeacon('/api/telemetry', blob)
      else fetch('/api/telemetry', { method: 'POST', body: payload, keepalive: true })
    }
    const push = (e: Ev) => {
      queue.push({ ...e, path: path(), t: Date.now(), seq: seq++ })
      if (queue.length >= 20) flush()
    }
    pushRef.current = push

    const onClick = (ev: MouseEvent) => {
      const t = ev.target as Element | null
      if (!t) return
      // PRIVACY: il testo viaggia solo se il click risolve a un elemento interattivo
      // sicuro (etichetta UI) fuori da [data-private]/contenteditable; altrimenti
      // l'evento porta solo selettore e coordinate.
      const safe = clickTextTarget(t)
      push({
        type: 'click',
        selector: buildSelector(t),
        ...(safe ? { text: (safe.textContent ?? '').trim().slice(0, 120) } : {}),
        x: Math.trunc(ev.clientX),
        y: Math.trunc(ev.clientY),
      })
    }
    const onInput = (ev: Event) => {
      const t = ev.target as Element | null
      if (!t || isProtectedInput(t)) return
      // PRIVACY: mai inviare il testo digitato. Solo selettore + lunghezza numerica.
      push({ type: 'input', selector: buildSelector(t), len: (t as HTMLInputElement).value?.length ?? 0 })
    }
    const onScroll = throttle(() => {
      const depth = Math.round(
        (window.scrollY / Math.max(1, document.body.scrollHeight - window.innerHeight)) * 100
      )
      push({ type: 'scroll', text: String(isFinite(depth) ? depth : 0) })
    }, 1000)
    // PRIVACY: il messaggio d'errore può incorporare valori di input → cap client-side.
    const onError = (ev: ErrorEvent) => push({ type: 'error', text: ev.message?.slice(0, 120) })
    const heartbeat = setInterval(() => push({ type: 'heartbeat' }), 15000)

    document.addEventListener('click', onClick, true)
    document.addEventListener('input', onInput, true)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('error', onError)
    const onVisibilityChange = () => { if (document.hidden) flush() }
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('pagehide', flush)

    return () => {
      clearInterval(heartbeat)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('input', onInput, true)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('error', onError)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('pagehide', flush)
      pushRef.current = null
      flush()
    }
  }, [])

  // Un pageview per ogni cambio di pathname (incluso il mount iniziale): copre anche
  // le soft navigation dell'App Router, che non rimontano il provider.
  useEffect(() => {
    pushRef.current?.({ type: 'pageview' })
  }, [pathname])

  return null
}
