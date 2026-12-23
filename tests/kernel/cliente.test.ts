// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'

type Cliente = {
  buildSelector(el: Element): string
  clickText(el: Element): string | undefined
  inputText(el: Element): string
  isProtectedInput(el: Element): boolean
  throttle<T extends (...a: never[]) => void>(fn: T, ms: number): T
  deliverTelemetry(payload: string, endpoint?: string): void
  creaOggettoRamo(config: { ramo: string; io: string }, fetchImpl?: unknown): any
}
let buildSelector: Cliente['buildSelector'], clickText: Cliente['clickText'], inputText: Cliente['inputText']
let isProtectedInput: Cliente['isProtectedInput'], throttle: Cliente['throttle']
let deliverTelemetry: Cliente['deliverTelemetry'], creaOggettoRamo: Cliente['creaOggettoRamo']

beforeAll(async () => {
  ;(globalThis as any).__ESPERIMENTO_NO_AVVIO = true
  // @ts-expect-error script classico senza tipi
  await import('../../public/kernel/cliente.js')
  ;({ buildSelector, clickText, inputText, isProtectedInput, throttle, deliverTelemetry, creaOggettoRamo } =
    (globalThis as any).Esperimento as Cliente)
})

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

describe('clickText', () => {
  it('risale all\'elemento interattivo più vicino (closest) e ne prende il testo', () => {
    document.body.innerHTML = '<button id="b"><span id="inner">Vai</span> avanti</button>'
    expect(clickText(document.getElementById('b')!)).toBe('Vai avanti')
    expect(clickText(document.getElementById('inner')!)).toBe('Vai avanti')
  })
  it('accetta a, label, summary e [role="button"]', () => {
    document.body.innerHTML =
      '<a id="a" href="#">link</a><label id="l">campo</label>' +
      '<details><summary id="s">apri</summary></details><div id="r" role="button">finto</div>'
    expect(clickText(document.getElementById('a')!)).toBe('link')
    expect(clickText(document.getElementById('l')!)).toBe('campo')
    expect(clickText(document.getElementById('s')!)).toBe('apri')
    expect(clickText(document.getElementById('r')!)).toBe('finto')
  })
  it('cattura anche il testo di elementi non interattivi (contenuti scritti dagli utenti)', () => {
    document.body.innerHTML = '<ul><li id="voce">una voce scritta da qualcuno</li></ul><p id="p">para</p>'
    expect(clickText(document.getElementById('voce')!)).toBe('una voce scritta da qualcuno')
    expect(clickText(document.getElementById('p')!)).toBe('para')
  })
  it('cattura il testo anche dentro contenteditable e data-private', () => {
    document.body.innerHTML =
      '<div contenteditable="true"><button id="c">bozza</button></div>' +
      '<section data-private><button id="d">ex privato</button></section>'
    expect(clickText(document.getElementById('c')!)).toBe('bozza')
    expect(clickText(document.getElementById('d')!)).toBe('ex privato')
  })
  it('normalizza gli spazi, tronca a 120 caratteri e ritorna undefined se vuoto', () => {
    document.body.innerHTML =
      '<p id="spazi">  a \n\n  b  </p><p id="lungo">' + 'x'.repeat(300) + '</p><div id="vuoto">  </div>'
    expect(clickText(document.getElementById('spazi')!)).toBe('a b')
    expect(clickText(document.getElementById('lungo')!)).toHaveLength(120)
    expect(clickText(document.getElementById('vuoto')!)).toBeUndefined()
  })
})

describe('isProtectedInput', () => {
  it('protegge solo i campi password (il PIN): tutto il resto viene registrato', () => {
    document.body.innerHTML =
      '<input type="password" id="p"><input id="n"><input id="d" data-private><textarea id="t"></textarea>'
    expect(isProtectedInput(document.getElementById('p')!)).toBe(true)
    expect(isProtectedInput(document.getElementById('n')!)).toBe(false)
    expect(isProtectedInput(document.getElementById('d')!)).toBe(false)
    expect(isProtectedInput(document.getElementById('t')!)).toBe(false)
  })
})

describe('inputText', () => {
  it('legge il valore di input, textarea e select', () => {
    document.body.innerHTML =
      '<input id="i" value="ciao"><textarea id="t">riga uno\nriga due</textarea>' +
      '<select id="s"><option value="a">A</option><option value="b" selected>B</option></select>'
    expect(inputText(document.getElementById('i')!)).toBe('ciao')
    expect(inputText(document.getElementById('t')!)).toBe('riga uno\nriga due')
    expect(inputText(document.getElementById('s')!)).toBe('b')
  })
  it('legge il testo di un contenteditable', () => {
    document.body.innerHTML = '<div id="e" contenteditable="true">scritto a mano</div>'
    expect(inputText(document.getElementById('e')!)).toBe('scritto a mano')
  })
  it('tronca a 2000 caratteri', () => {
    document.body.innerHTML = '<textarea id="t"></textarea>'
    const t = document.getElementById('t') as HTMLTextAreaElement
    t.value = 'y'.repeat(5000)
    expect(inputText(t)).toHaveLength(2000)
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

describe('creaOggettoRamo', () => {
  const risposta = (status: number, corpo: unknown) =>
    Promise.resolve(new Response(JSON.stringify(corpo), { status }))

  it('crea: POST /api/ramo/blu/voci con {dati}', async () => {
    const f = vi.fn(() => risposta(201, { documento: { id: 'a' } }))
    const ramo = creaOggettoRamo({ ramo: 'blu', io: 'abc' }, f)
    const doc = await ramo.crea('voci', { t: 'x' })
    expect(doc).toEqual({ id: 'a' })
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/ramo/blu/voci')
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{"dati":{"t":"x"}}')
  })
  it('incrementa: POST .../incrementa con {campo, delta:1}', async () => {
    const f = vi.fn(() => risposta(200, { documento: { id: 'p1', n: 1 } }))
    const ramo = creaOggettoRamo({ ramo: 'blu', io: 'abc' }, f)
    await ramo.incrementa('punti', 'p1', 'n')
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/ramo/blu/punti/p1/incrementa')
    expect(init.body).toBe('{"campo":"n","delta":1}')
  })
  it('errore HTTP: rifiuta con codice', async () => {
    const f = vi.fn(() => risposta(409, { errore: 'esiste' }))
    const ramo = creaOggettoRamo({ ramo: 'blu', io: 'abc' }, f)
    await expect(ramo.crea('voci', {}, 'a')).rejects.toMatchObject({ codice: 'esiste' })
  })
  it('errore senza codice del kernel (5xx, 405, corpo non JSON): codice http_<stato>', async () => {
    const testo = vi.fn(() => Promise.resolve(new Response('<html>errore</html>', { status: 502 })))
    await expect(creaOggettoRamo({ ramo: 'blu', io: 'abc' }, testo).crea('voci', {}))
      .rejects.toMatchObject({ codice: 'http_502', status: 502, message: 'http_502' })
    const vuoto = vi.fn(() => risposta(405, {}))
    await expect(creaOggettoRamo({ ramo: 'blu', io: 'abc' }, vuoto).aggiorna('voci', 'a', {}))
      .rejects.toMatchObject({ codice: 'http_405', status: 405 })
    const nullo = vi.fn(() => risposta(500, null))
    await expect(creaOggettoRamo({ ramo: 'blu', io: 'abc' }, nullo).leggi('voci', 'a'))
      .rejects.toMatchObject({ codice: 'http_500' })
  })
  it('429: rifiuta con codice troppe_richieste come gli altri errori', async () => {
    const f = vi.fn(() => risposta(429, { errore: 'troppe_richieste' }))
    await expect(creaOggettoRamo({ ramo: 'blu', io: 'abc' }, f).incrementa('punti', 'p', 'n'))
      .rejects.toMatchObject({ codice: 'troppe_richieste', status: 429 })
  })
  it('leggi: null su 404; elenca passa i parametri; aggiorna usa PATCH', async () => {
    const f = vi.fn((url: string) =>
      url.endsWith('/zz') ? risposta(404, { errore: 'non_trovato' }) : risposta(200, { documenti: [], documento: {} }))
    const ramo = creaOggettoRamo({ ramo: 'blu', io: 'abc' }, f)
    expect(await ramo.leggi('voci', 'zz')).toBeNull()
    await ramo.elenca('voci', { limite: 5, ordine: 'desc' })
    expect((f.mock.calls[1] as unknown as [string])[0]).toBe('/api/ramo/blu/voci?limite=5&ordine=desc')
    await ramo.aggiorna('voci', 'a b', { x: 1 })
    const [url, init] = f.mock.calls[2] as unknown as [string, RequestInit]
    expect(url).toBe('/api/ramo/blu/voci/a%20b')
    expect(init.method).toBe('PATCH')
    expect(init.body).toBe('{"campi":{"x":1}}')
  })
  it('io() e locale su localStorage con prefisso', () => {
    // happy-dom sotto Node recente non espone localStorage: ne stubbiamo uno in memoria.
    const mem = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    })
    const ramo = creaOggettoRamo({ ramo: 'blu', io: 'abc' }, vi.fn())
    expect(ramo.io()).toBe('abc')
    ramo.locale.set('k', { a: 1 })
    expect(localStorage.getItem('ramo:blu:k')).toBe('{"a":1}')
    expect(ramo.locale.get('k')).toEqual({ a: 1 })
    ramo.locale.remove('k')
    expect(ramo.locale.get('k')).toBeNull()
    vi.unstubAllGlobals()
  })
})

describe('avvia', () => {
  type Ev = { type: string; path?: string }
  let beacon: ReturnType<typeof vi.fn>
  let E: { avvia(): void; ferma(): void }
  const leggiBlob = async () => {
    const out: Ev[] = []
    for (const c of beacon.mock.calls) out.push(...JSON.parse(await (c[1] as Blob).text()).events)
    return out
  }

  beforeEach(async () => {
    vi.resetModules()
    beacon = vi.fn(() => true)
    vi.stubGlobal('navigator', { sendBeacon: beacon })
    delete (globalThis as any).ramo
    delete (globalThis as any).__ESPERIMENTO
    ;(globalThis as any).__ESPERIMENTO_NO_AVVIO = true
    history.replaceState(null, '', '/')
    document.body.innerHTML = '<button id="b">ok</button>'
    // @ts-expect-error script classico senza tipi
    await import('../../public/kernel/cliente.js')
    E = (globalThis as any).Esperimento
  })
  afterEach(() => {
    E.ferma()
    vi.unstubAllGlobals()
    delete (globalThis as any).ramo
    delete (globalThis as any).__ESPERIMENTO
  })

  it('avvia() chiamata due volte installa i listener una volta sola', async () => {
    E.avvia(); E.avvia()
    document.getElementById('b')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    window.dispatchEvent(new Event('pagehide'))
    const ev = await leggiBlob()
    expect(ev.filter((e) => e.type === 'click')).toHaveLength(1)
    expect(ev.filter((e) => e.type === 'pageview')).toHaveLength(1)
  })

  it('pageview al caricamento, su pushState a nuovo path e su popstate; non su replaceState allo stesso path', async () => {
    E.avvia()
    history.replaceState(null, '', '/')
    history.pushState(null, '', '/a')
    history.pushState(null, '', '/b')
    history.replaceState(null, '', '/a')
    history.replaceState(null, '', '/a')
    window.dispatchEvent(new PopStateEvent('popstate'))
    window.dispatchEvent(new Event('pagehide'))
    const pv = (await leggiBlob()).filter((e) => e.type === 'pageview').map((e) => e.path)
    // load '/', push '/a', push '/b', replace '/a'; il secondo replace e il popstate (stesso path) no
    expect(pv).toEqual(['/', '/a', '/b', '/a'])
  })

  it('popstate con pathname cambiato emette un pageview', async () => {
    E.avvia()
    history.pushState(null, '', '/x')
    history.replaceState(null, '', '/y')
    window.dispatchEvent(new PopStateEvent('popstate'))
    window.dispatchEvent(new Event('pagehide'))
    const pv = (await leggiBlob()).filter((e) => e.type === 'pageview').map((e) => e.path)
    expect(pv).toEqual(['/', '/x', '/y'])
  })

  it('flush a 20 eventi in coda con un solo sendBeacon', async () => {
    E.avvia() // 1 pageview in coda
    const b = document.getElementById('b')!
    for (let i = 0; i < 18; i++) b.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(beacon).not.toHaveBeenCalled()
    b.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(beacon).toHaveBeenCalledTimes(1)
    expect(JSON.parse(await (beacon.mock.calls[0][1] as Blob).text()).events).toHaveLength(20)
  })

  it('invio periodico: la coda parte entro 5 s anche sotto i 20 eventi; ferma() smette', async () => {
    vi.useFakeTimers()
    try {
      E.avvia(); E.avvia() // idempotente: un solo timer
      document.getElementById('b')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      vi.advanceTimersByTime(4999)
      expect(beacon).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(beacon).toHaveBeenCalledTimes(1)
      expect((await leggiBlob()).map((e) => e.type)).toEqual(['pageview', 'click'])
      // coda vuota: nessun invio a vuoto
      vi.advanceTimersByTime(5000)
      expect(beacon).toHaveBeenCalledTimes(1)
      document.getElementById('b')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      E.ferma() // svuota la coda una volta e smonta il timer
      expect(beacon).toHaveBeenCalledTimes(2)
      document.getElementById('b')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      vi.advanceTimersByTime(60_000)
      expect(beacon).toHaveBeenCalledTimes(2)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('ramo è definito solo se __ESPERIMENTO è impostato prima di avvia()', () => {
    E.avvia()
    expect((globalThis as any).ramo).toBeUndefined()
    E.ferma()
    ;(globalThis as any).__ESPERIMENTO = { ramo: 'blu', io: 'abc' }
    E.avvia()
    expect((globalThis as any).ramo.io()).toBe('abc')
  })
})

/** Ambiente comune ai test dell'uso: script caricato da capo, sendBeacon finto, eventi letti dai blob. */
function ambienteUso(html: string) {
  const s = {
    beacon: vi.fn(() => true) as ReturnType<typeof vi.fn>,
    E: null as unknown as { avvia(): void; ferma(): void },
    async eventi(): Promise<any[]> {
      window.dispatchEvent(new Event('pagehide'))
      const out: any[] = []
      for (const c of s.beacon.mock.calls) out.push(...JSON.parse(await (c[1] as Blob).text()).events)
      return out
    },
  }
  beforeEach(async () => {
    vi.resetModules()
    s.beacon = vi.fn(() => true)
    vi.stubGlobal('navigator', { sendBeacon: s.beacon })
    delete (globalThis as any).ramo
    delete (globalThis as any).__ESPERIMENTO
    ;(globalThis as any).__ESPERIMENTO_NO_AVVIO = true
    history.replaceState(null, '', '/')
    document.body.innerHTML = html
    // @ts-expect-error script classico senza tipi
    await import('../../public/kernel/cliente.js')
    s.E = (globalThis as any).Esperimento
  })
  afterEach(() => {
    s.E.ferma()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    delete (globalThis as any).ramo
    delete (globalThis as any).__ESPERIMENTO
  })
  return s
}

const puntatore = (el: Element | Window, tipo: string, x: number, y: number) =>
  el.dispatchEvent(new PointerEvent(tipo, { bubbles: true, clientX: x, clientY: y, pointerId: 1 }))
const clic = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }))

describe('uso: visita, dispositivo, trascinamenti', () => {
  const a = ambienteUso('<button id="b">ok</button>')
  const b = () => document.getElementById('b')!

  it('ogni evento porta lo stesso id di visita; il pageview porta lo schermo', async () => {
    a.E.avvia()
    clic(b())
    const ev = await a.eventi()
    const v = ev[0].meta.v
    expect(v).toMatch(/^[0-9a-f]{12}$/)
    expect(ev.every((e) => e.meta?.v === v)).toBe(true)
    const pv = ev.find((e) => e.type === 'pageview')
    expect(pv.meta).toMatchObject({ w: window.innerWidth, h: window.innerHeight, sw: screen.width })
    expect(typeof pv.meta.touch).toBe('boolean')
  })

  it('pagina ancora in caricamento: lo schermo si misura a DOMContentLoaded (dopo il meta viewport del seme)', async () => {
    Object.defineProperty(document, 'readyState', { configurable: true, get: () => 'loading' })
    try {
      a.E.avvia()
      vi.stubGlobal('innerWidth', 390)
      document.dispatchEvent(new Event('DOMContentLoaded'))
      const pv = (await a.eventi()).filter((e) => e.type === 'pageview')
      expect(pv).toHaveLength(1)
      expect(pv[0].meta.w).toBe(390)
    } finally {
      delete (document as any).readyState
    }
  })

  it('pointerdown → pointerup a ≥ 10 px è un drag, e il click dello stesso gesto non si registra', async () => {
    a.E.avvia()
    puntatore(b(), 'pointerdown', 10, 10); puntatore(b(), 'pointermove', 40, 10); puntatore(b(), 'pointerup', 40, 10)
    clic(b())
    const ev = await a.eventi()
    const drag = ev.filter((e) => e.type === 'drag')
    expect(drag).toHaveLength(1)
    expect(drag[0].selector).toContain('#b')
    expect(drag[0]).toMatchObject({ x: 10, y: 10, meta: { x2: 40, y2: 10 } })
    expect(typeof drag[0].meta.ms).toBe('number')
    expect(ev.filter((e) => e.type === 'click')).toHaveLength(0)
  })

  it('il selettore del drag è quello dell\'elemento su cui è iniziato, anche se il seme lo ridisegna', async () => {
    document.body.innerHTML = '<div id="t"><span>a</span></div>'
    a.E.avvia()
    const g1 = document.querySelector('#t span')!
    puntatore(g1, 'pointerdown', 10, 10); puntatore(g1, 'pointermove', 40, 10)
    document.getElementById('t')!.innerHTML = '<span>a</span>' // il seme ridisegna: il pezzo è staccato
    puntatore(document.body, 'pointerup', 40, 10)
    const drag = (await a.eventi()).filter((e) => e.type === 'drag')
    expect(drag).toHaveLength(1)
    expect(drag[0].selector).toContain('#t')
  })

  it('dopo un drag, il click successivo di un gesto nuovo si registra', async () => {
    a.E.avvia()
    puntatore(b(), 'pointerdown', 10, 10); puntatore(b(), 'pointerup', 40, 10); clic(b())
    puntatore(b(), 'pointerdown', 10, 10); puntatore(b(), 'pointerup', 10, 10); clic(b())
    const ev = await a.eventi()
    expect(ev.filter((e) => e.type === 'drag')).toHaveLength(1)
    expect(ev.filter((e) => e.type === 'click')).toHaveLength(1)
  })

  it('un drag senza click finale non fa perdere il click del gesto dopo', async () => {
    a.E.avvia()
    puntatore(b(), 'pointerdown', 10, 10); puntatore(b(), 'pointerup', 40, 10)
    puntatore(b(), 'pointerdown', 10, 10); puntatore(b(), 'pointerup', 10, 10); clic(b())
    const ev = await a.eventi()
    expect(ev.filter((e) => e.type === 'click')).toHaveLength(1)
  })

  it('sotto i 10 px è solo un click', async () => {
    a.E.avvia()
    puntatore(b(), 'pointerdown', 10, 10); puntatore(b(), 'pointerup', 15, 10); clic(b())
    const ev = await a.eventi()
    expect(ev.filter((e) => e.type === 'drag')).toHaveLength(0)
    expect(ev.filter((e) => e.type === 'click')).toHaveLength(1)
  })

  it('pointercancel dopo ≥ 10 px è un drag', async () => {
    vi.useFakeTimers()
    a.E.avvia()
    puntatore(b(), 'pointerdown', 10, 10); puntatore(b(), 'pointermove', 40, 10); puntatore(b(), 'pointercancel', 40, 10)
    vi.advanceTimersByTime(200)
    const ev = await a.eventi()
    expect(ev.filter((e) => e.type === 'drag')).toHaveLength(1)
  })

  it('pan del telefono: lo scroll arriva dopo il pointercancel, e non è un drag', async () => {
    vi.useFakeTimers()
    a.E.avvia()
    puntatore(b(), 'pointerdown', 10, 10); puntatore(b(), 'pointermove', 10, 60); puntatore(b(), 'pointercancel', 10, 60)
    window.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(200)
    expect((await a.eventi()).filter((e) => e.type === 'drag')).toHaveLength(0)
  })

  it('dragstart … dragend nativo è un drag', async () => {
    a.E.avvia()
    b().dispatchEvent(new MouseEvent('dragstart', { bubbles: true, clientX: 10, clientY: 10 }))
    b().dispatchEvent(new MouseEvent('dragend', { bubbles: true, clientX: 60, clientY: 10 }))
    const ev = await a.eventi()
    const drag = ev.filter((e) => e.type === 'drag')
    expect(drag).toHaveLength(1)
    expect(drag[0]).toMatchObject({ x: 10, y: 10, meta: { x2: 60, y2: 10 } })
  })

  it('se la pagina scorre durante il gesto non è un drag', async () => {
    a.E.avvia()
    puntatore(b(), 'pointerdown', 10, 10)
    window.dispatchEvent(new Event('scroll'))
    puntatore(b(), 'pointermove', 40, 10); puntatore(b(), 'pointerup', 40, 10)
    const ev = await a.eventi()
    expect(ev.filter((e) => e.type === 'drag')).toHaveLength(0)
  })
})

describe('uso: invio e pause', () => {
  const a = ambienteUso('<input id="c"><button id="b">ok</button>')
  const c = () => document.getElementById('c') as HTMLInputElement
  const b = () => document.getElementById('b')!
  const scrivi = (testo: string) => { c().value = testo; c().dispatchEvent(new Event('input', { bubbles: true })) }
  const tipo = (ev: any[], t: string) => ev.filter((e) => e.type === t)

  it('campo scritto e svuotato dalla pagina dopo un click: invio svuotato con la lunghezza', async () => {
    vi.useFakeTimers()
    a.E.avvia()
    scrivi('ciao'); clic(b()); c().value = ''
    vi.advanceTimersByTime(300)
    const inv = tipo(await a.eventi(), 'invio')
    expect(inv).toHaveLength(1)
    expect(inv[0].selector).toContain('#c')
    expect(inv[0].meta).toMatchObject({ len: 4, come: 'svuotato' })
    expect(inv[0].text).toBeUndefined()
  })

  it('anche con Invio (keydown Enter) al posto del click', async () => {
    vi.useFakeTimers()
    a.E.avvia()
    scrivi('ciao')
    c().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); c().value = ''
    vi.advanceTimersByTime(300)
    expect(tipo(await a.eventi(), 'invio')).toHaveLength(1)
  })

  it('il campo che resta pieno dopo il click non è inviato', async () => {
    vi.useFakeTimers()
    a.E.avvia()
    scrivi('ciao'); clic(b())
    vi.advanceTimersByTime(300)
    expect(tipo(await a.eventi(), 'invio')).toHaveLength(0)
  })

  it('la persona che cancella a mano (input con valore vuoto) non è un invio', async () => {
    vi.useFakeTimers()
    a.E.avvia()
    scrivi('ciao'); scrivi(''); clic(b())
    vi.advanceTimersByTime(300)
    expect(tipo(await a.eventi(), 'invio')).toHaveLength(0)
  })

  const conRamo = () => {
    ;(globalThis as any).__ESPERIMENTO = { ramo: 'r', io: 'u' }
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ documento: {} }), { status: 200 }))))
    a.E.avvia()
    return (globalThis as any).ramo
  }

  it('ramo.crea entro 3 s dalla digitazione: invio salvato, senza svuotare il campo', async () => {
    vi.useFakeTimers()
    const ramo = conRamo()
    scrivi('ciao'); vi.advanceTimersByTime(1000)
    await ramo.crea('x', {})
    const inv = tipo(await a.eventi(), 'invio')
    expect(inv).toHaveLength(1)
    expect(inv[0].meta).toMatchObject({ len: 4, come: 'salvato' })
  })

  it('ramo.aggiorna e ramo.incrementa valgono come ramo.crea', async () => {
    vi.useFakeTimers()
    const ramo = conRamo()
    scrivi('uno'); clic(b()); await ramo.aggiorna('x', 'a', {})
    scrivi('due'); clic(b()); await ramo.incrementa('x', 'a', 'n')
    expect(tipo(await a.eventi(), 'invio')).toHaveLength(2)
  })

  it('ramo.crea dopo 3 s dalla digitazione: nessun invio', async () => {
    vi.useFakeTimers()
    const ramo = conRamo()
    scrivi('ciao'); vi.advanceTimersByTime(3001)
    await ramo.crea('x', {})
    expect(tipo(await a.eventi(), 'invio')).toHaveLength(0)
  })

  it('dopo un invio la stessa bozza non si invia due volte; dopo un click la digitazione apre una bozza nuova', async () => {
    vi.useFakeTimers()
    const ramo = conRamo()
    scrivi('ciao'); clic(b()); await ramo.crea('x', {}); await ramo.crea('x', {})
    expect(tipo(await a.eventi(), 'invio')).toHaveLength(1)
    scrivi('altro'); clic(b()); await ramo.crea('x', {})
    expect(tipo(await a.eventi(), 'invio')).toHaveLength(2)
  })

  it('un seme che salva a ogni tasto: un solo invio per digitazione continua; una pausa di 3 s ne apre un\'altra', async () => {
    vi.useFakeTimers()
    const ramo = conRamo()
    for (const t of ['c', 'ci', 'cia', 'ciao']) { scrivi(t); await ramo.aggiorna('x', 'a', {}); vi.advanceTimersByTime(200) }
    expect(tipo(await a.eventi(), 'invio')).toHaveLength(1)
    vi.advanceTimersByTime(4000)
    scrivi('ciao!'); await ramo.aggiorna('x', 'a', {})
    expect(tipo(await a.eventi(), 'invio')).toHaveLength(2)
  })

  it('8 s senza azioni e poi un click: pausa con durata e selettore del click', async () => {
    vi.useFakeTimers()
    a.E.avvia()
    vi.advanceTimersByTime(9000)
    puntatore(b(), 'pointerdown', 5, 5); puntatore(b(), 'pointerup', 5, 5); clic(b())
    const p = tipo(await a.eventi(), 'pausa')
    expect(p).toHaveLength(1)
    expect(p[0].selector).toContain('#b')
    expect(p[0].meta.ms).toBeGreaterThanOrEqual(9000)
  })

  it('sotto gli 8 s nessuna pausa', async () => {
    vi.useFakeTimers()
    a.E.avvia()
    vi.advanceTimersByTime(7000)
    puntatore(b(), 'pointerdown', 5, 5)
    expect(tipo(await a.eventi(), 'pausa')).toHaveLength(0)
  })

  it('il movimento del mouse non interrompe la pausa', async () => {
    vi.useFakeTimers()
    a.E.avvia()
    vi.advanceTimersByTime(4000); puntatore(b(), 'pointermove', 5, 5)
    vi.advanceTimersByTime(5000); puntatore(b(), 'pointerdown', 5, 5)
    const p = tipo(await a.eventi(), 'pausa')
    expect(p).toHaveLength(1)
    expect(p[0].meta.ms).toBeGreaterThanOrEqual(9000)
  })

  it('il tempo con la pagina nascosta non conta', async () => {
    vi.useFakeTimers()
    a.E.avvia()
    const nascosta = (v: boolean) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => v })
      document.dispatchEvent(new Event('visibilitychange'))
    }
    try {
      nascosta(true); vi.advanceTimersByTime(20_000); nascosta(false)
      vi.advanceTimersByTime(2000); puntatore(b(), 'pointerdown', 5, 5)
      expect(tipo(await a.eventi(), 'pausa')).toHaveLength(0)
    } finally {
      delete (document as any).hidden
    }
  })
})
