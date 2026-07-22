// Elementi interattivi il cui testo è un'etichetta UI, non contenuto dell'utente.
const SAFE_CLICK_TEXT_SELECTOR = 'button, a, label, summary, [role="button"]'
// Ascendenti che rendono il testo potenzialmente digitato/privato.
const PRIVATE_ANCESTOR_SELECTOR =
  '[data-private], [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'

/**
 * PRIVACY: decide se (e da quale elemento) catturare il testo di un click.
 * Ritorna l'elemento interattivo sicuro (button/a/label/summary/[role=button])
 * risolto via closest(), oppure null se il click non atterra su un elemento
 * sicuro, se questo sta dentro [data-private] o un contenteditable attivo
 * (ascendente), o se contiene al suo interno un discendente privato/
 * contenteditable (es. <button><span data-private>segreto</span></button>):
 * in quel caso l'evento viaggia senza testo (solo selettore e coordinate).
 */
export function clickTextTarget(el: Element): Element | null {
  const target = el.closest(SAFE_CLICK_TEXT_SELECTOR)
  if (!target) return null
  if (target.closest(PRIVATE_ANCESTOR_SELECTOR)) return null
  if (target.querySelector(PRIVATE_ANCESTOR_SELECTOR)) return null
  return target
}

export function isProtectedInput(el: Element): boolean {
  if (el instanceof HTMLInputElement && el.type === 'password') return true
  if (el.closest('[data-private]')) return true
  return false
}

export function buildSelector(el: Element): string {
  const parts: string[] = []
  let node: Element | null = el
  let depth = 0
  while (node && depth < 5 && node.tagName.toLowerCase() !== 'body') {
    if (node.id) {
      parts.unshift(`#${node.id}`)
      break
    }
    const tag = node.tagName.toLowerCase()
    const parent: Element | null = node.parentElement
    if (parent) {
      const sameTag = Array.from(parent.children).filter((c) => c.tagName === node!.tagName)
      if (sameTag.length > 1) {
        const idx = sameTag.indexOf(node) + 1
        parts.unshift(`${tag}:nth-of-type(${idx})`)
      } else {
        parts.unshift(tag)
      }
    } else {
      parts.unshift(tag)
    }
    node = parent
    depth++
  }
  return parts.join(' > ')
}

export function throttle<T extends (...args: never[]) => void>(fn: T, ms: number): T {
  let last = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  return ((...args: never[]) => {
    const now = Date.now()
    const remaining = ms - (now - last)
    if (remaining <= 0) {
      last = now
      fn(...args)
    } else if (!timer) {
      timer = setTimeout(() => {
        last = Date.now()
        timer = null
        fn(...args)
      }, remaining)
    }
  }) as T
}

export function deliverTelemetry(payload: string, endpoint = '/api/telemetry'): void {
  const fallback = () => {
    void fetch(endpoint, {
      method: 'POST',
      body: payload,
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
    }).catch(() => {})
  }

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'application/json' })
      if (navigator.sendBeacon(endpoint, blob)) return
    }
  } catch {
    // Il fallback fetch copre anche implementazioni di sendBeacon difettose.
  }
  fallback()
}
