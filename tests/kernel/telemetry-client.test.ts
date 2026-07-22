// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest'
import {
  buildSelector, clickTextTarget, deliverTelemetry, isProtectedInput, throttle,
} from '@/lib/kernel/telemetry-client'

describe('buildSelector', () => {
  it('usa l\'id quando presente', () => {
    document.body.innerHTML = '<div><button id="go">vai</button></div>'
    const el = document.getElementById('go')!
    expect(buildSelector(el)).toContain('#go')
  })
  it('genera un path con tag e nth-of-type senza id', () => {
    document.body.innerHTML = '<section><p>a</p><p>b</p></section>'
    const second = document.querySelectorAll('p')[1]
    const sel = buildSelector(second)
    expect(sel).toMatch(/p:nth-of-type\(2\)/)
  })
})

describe('clickTextTarget', () => {
  it('risolve gli elementi interattivi sicuri, anche da un figlio (closest)', () => {
    document.body.innerHTML = '<button id="b"><span id="inner">Vai</span></button>'
    expect(clickTextTarget(document.getElementById('b')!)?.id).toBe('b')
    // click sullo <span> dentro il bottone → risale al bottone
    expect(clickTextTarget(document.getElementById('inner')!)?.id).toBe('b')
  })
  it('accetta a, label, summary e [role="button"]', () => {
    document.body.innerHTML =
      '<a id="a" href="#">link</a><label id="l">campo</label>' +
      '<details><summary id="s">apri</summary></details><div id="r" role="button">finto</div>'
    for (const id of ['a', 'l', 's', 'r']) {
      expect(clickTextTarget(document.getElementById(id)!)?.id).toBe(id)
    }
  })
  it('ritorna null per elementi non interattivi (div, p, span nudi)', () => {
    document.body.innerHTML = '<div id="d">testo digitato echo</div><p id="p">para</p>'
    expect(clickTextTarget(document.getElementById('d')!)).toBeNull()
    expect(clickTextTarget(document.getElementById('p')!)).toBeNull()
  })
  it('ritorna null se l\'elemento sicuro è dentro [data-private] (anche annidato)', () => {
    document.body.innerHTML =
      '<section data-private><div><button id="b">segreto</button></div></section>' +
      '<button id="fuori">ok</button>'
    expect(clickTextTarget(document.getElementById('b')!)).toBeNull()
    // il figlio del bottone privato risale al bottone, che resta escluso
    expect(clickTextTarget(document.getElementById('fuori')!)?.id).toBe('fuori')
  })
  it('ritorna null dentro contenteditable ("", "true", nudo), non con "false"', () => {
    document.body.innerHTML =
      '<div contenteditable><button id="c1">x</button></div>' +
      '<div contenteditable=""><button id="c2">x</button></div>' +
      '<div contenteditable="true"><button id="c3">x</button></div>' +
      '<div contenteditable="false"><button id="c4">x</button></div>'
    expect(clickTextTarget(document.getElementById('c1')!)).toBeNull()
    expect(clickTextTarget(document.getElementById('c2')!)).toBeNull()
    expect(clickTextTarget(document.getElementById('c3')!)).toBeNull()
    // contenteditable="false" NON è editabile: il testo è un'etichetta legittima
    expect(clickTextTarget(document.getElementById('c4')!)?.id).toBe('c4')
  })
  it('ritorna null se l\'elemento sicuro È ESSO STESSO contenteditable o data-private', () => {
    document.body.innerHTML =
      '<div id="e" role="button" contenteditable="true">bozza utente</div>' +
      '<button id="p" data-private>pin</button>'
    expect(clickTextTarget(document.getElementById('e')!)).toBeNull()
    expect(clickTextTarget(document.getElementById('p')!)).toBeNull()
  })
  it('ritorna null se l\'elemento sicuro CONTIENE un discendente privato (data-private o contenteditable)', () => {
    document.body.innerHTML =
      '<button id="b"><span data-private>segreto</span></button>' +
      '<button id="c"><span contenteditable="true">bozza</span></button>' +
      '<button id="ok">testo pubblico</button>'
    // click diretto sul bottone che contiene un discendente privato → nessun testo
    expect(clickTextTarget(document.getElementById('b')!)).toBeNull()
    expect(clickTextTarget(document.getElementById('c')!)).toBeNull()
    // click sullo stesso discendente privato (risale al bottone via closest) → resta escluso
    expect(clickTextTarget(document.querySelector('#b span')!)).toBeNull()
    // bottone senza discendenti privati → testo catturato normalmente
    expect(clickTextTarget(document.getElementById('ok')!)?.id).toBe('ok')
  })
  it('ritorna null anche cliccando il figlio NON privato, se un fratello privato convive nello stesso elemento sicuro', () => {
    document.body.innerHTML =
      '<button id="mix"><span id="label">pubblico</span><span data-private>segreto</span></button>'
    // il click sul figlio pubblico risale al bottone (closest), il cui textContent
    // includerebbe anche "segreto": il fratello privato sopprime la cattura del testo
    expect(clickTextTarget(document.querySelector('#label')!)).toBeNull()
  })
})

describe('isProtectedInput', () => {
  it('protegge i campi password e quelli marcati data-private', () => {
    document.body.innerHTML = '<input type="password" id="p"><input id="n"><input id="d" data-private>'
    expect(isProtectedInput(document.getElementById('p')!)).toBe(true)
    expect(isProtectedInput(document.getElementById('d')!)).toBe(true)
    expect(isProtectedInput(document.getElementById('n')!)).toBe(false)
  })
})

describe('throttle', () => {
  it('esegue al più una volta entro la finestra', () => {
    vi.useFakeTimers()
    const spy = vi.fn()
    const t = throttle(spy, 100)
    t(); t(); t()
    expect(spy).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(120)
    t()
    expect(spy).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })
})

describe('deliverTelemetry', () => {
  it('non usa fetch quando sendBeacon accetta il payload', () => {
    const sendBeacon = vi.fn(() => true)
    const fetchMock = vi.fn(() => Promise.resolve(new Response()))
    vi.stubGlobal('navigator', { sendBeacon })
    vi.stubGlobal('fetch', fetchMock)

    deliverTelemetry('{"events":[]}')

    expect(sendBeacon).toHaveBeenCalledOnce()
    expect(fetchMock).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it.each([
    ['rifiuta', vi.fn(() => false)],
    ['lancia', vi.fn(() => { throw new Error('quota') })],
  ])('usa fetch quando sendBeacon %s', (_label, sendBeacon) => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response()))
    vi.stubGlobal('navigator', { sendBeacon })
    vi.stubGlobal('fetch', fetchMock)

    deliverTelemetry('{"events":[]}')

    expect(fetchMock).toHaveBeenCalledWith('/api/telemetry', expect.objectContaining({
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
    }))
    vi.unstubAllGlobals()
  })

  it('usa fetch quando sendBeacon non è disponibile', () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response()))
    vi.stubGlobal('navigator', {})
    vi.stubGlobal('fetch', fetchMock)

    deliverTelemetry('{"events":[]}')

    expect(fetchMock).toHaveBeenCalledOnce()
    vi.unstubAllGlobals()
  })
})
