/**
 * Il riassunto dell'uso di un ramo per l'agente notturno: visite, dispositivi, percorsi, esito dei
 * campi, trascinamenti, esitazioni. Funzione pura sugli eventi della finestra (sonda già esclusa).
 * Ogni sezione ha un tetto: l'estratto deve restare abbastanza corto da leggerlo tutto.
 */

export type EventoUso = {
  session: string; user: string; type: string; selector: string
  ts: number; seq: number; at: number; len: number
  x: number | null; y: number | null
  meta: Record<string, unknown> | null
}

export type Visita = {
  visita: string; sessione: string; utente: string; inizio: number; ms: number; azioni: number
  dispositivo: 'telefono' | 'desktop' | null; prime: string[]; ultima: string | null
}

export type Uso = {
  visite: Visita[]
  visiteTotali: number
  dispositivi: Record<string, { telefono: number; desktop: number; schermi: string[] }>
  percorsi: { sequenza: [string, string, string]; n: number; utenti: number }[]
  campi: { selettore: string; scritte: number; inviate: number; abbandonate: number; perUtente: Record<string, { inviate: number; abbandonate: number }> }[]
  trascinamenti: { totale: number; utenti: number; perSelettore: { selettore: string; n: number; utenti: number; distanzaMedia: number }[] }
  esitazioni: { selettore: string; n: number; utenti: number; msMedi: number }[]
  esitazioniTotali: number
}

export const MAX_VISITE = 60
export const MAX_PRIME = 5
export const MAX_SCHERMI = 3
export const MAX_PERCORSI = 15
export const MAX_TRASCINATI = 20
export const MAX_ESITAZIONI = 10
export const MAX_CAMPI = 15
/** Come nel cliente: entro questo tempo dall'ultima digitazione, senza click, la bozza inviata continua. */
export const INVIO_SALVATO_MS = 3000
/** Telefono se lo schermo del dispositivo (`screen.width`) è al massimo così largo. */
export const LARGHEZZA_TELEFONO = 600

const AZIONI = new Set(['click', 'input', 'drag', 'invio', 'scroll'])

function cmp(a: EventoUso, b: EventoUso): number {
  return a.ts - b.ts || a.seq - b.seq || a.at - b.at
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const perN = <T extends { n: number }>(chiave: (x: T) => string) => (a: T, b: T) => b.n - a.n || chiave(a).localeCompare(chiave(b))

/** Le visite: per `meta.v`; gli eventi vecchi senza `meta.v` per sessione, nuova visita quando `seq` riparte. */
function raggruppaVisite(evs: EventoUso[]): Map<string, EventoUso[]> {
  const visite = new Map<string, EventoUso[]>()
  const vecchie = new Map<string, { n: number; seq: number }>()
  for (const e of evs) {
    const v = typeof e.meta?.v === 'string' ? e.meta.v : null
    let chiave: string
    if (v) chiave = v
    else {
      const s = vecchie.get(e.session)
      if (!s) vecchie.set(e.session, { n: 0, seq: e.seq })
      else { if (e.seq <= s.seq) s.n++; s.seq = e.seq }
      chiave = `${e.session}#${vecchie.get(e.session)!.n}`
    }
    const l = visite.get(chiave)
    if (l) l.push(e); else visite.set(chiave, [e])
  }
  return visite
}

/** Le azioni di una visita come etichette `<tipo> <selettore>`: un input per campo, uno scroll. */
function azioni(evs: EventoUso[]): string[] {
  const out: string[] = []
  const visti = new Set<string>()
  for (const e of evs) {
    if (!AZIONI.has(e.type)) continue
    const etichetta = e.type === 'scroll' ? 'scroll' : `${e.type} ${e.selector}`
    if (e.type === 'input' || e.type === 'scroll') {
      if (visti.has(etichetta)) continue
      visti.add(etichetta)
    }
    out.push(etichetta)
  }
  return out
}

function dispositivo(evs: EventoUso[]): 'telefono' | 'desktop' | null {
  const pv = evs.find((e) => e.type === 'pageview' && num(e.meta?.sw) !== null)
  if (!pv) return null
  return (num(pv.meta?.sw) as number) <= LARGHEZZA_TELEFONO ? 'telefono' : 'desktop'
}

export function riassumiUso(eventi: EventoUso[]): Uso {
  const evs = [...eventi].sort(cmp)
  const gruppi = [...raggruppaVisite(evs).entries()]

  const tutte = gruppi.map(([visita, l]) => {
    const a = azioni(l)
    return {
      visita, sessione: l[0].session, utente: l[0].user, inizio: l[0].ts, ms: l[l.length - 1].ts - l[0].ts,
      azioni: a.length, dispositivo: dispositivo(l), prime: a.slice(0, MAX_PRIME), ultima: a.length ? a[a.length - 1] : null,
      _azioni: a, _eventi: l,
    }
  }).sort((x, y) => y.inizio - x.inizio || x.visita.localeCompare(y.visita))

  const visite: Visita[] = tutte.slice(0, MAX_VISITE).map(({ _azioni, _eventi, ...v }) => v)

  // Dispositivi: visite per dispositivo e schermi distinti (finestra disegnata, w x h), per persona.
  const dispositivi: Uso['dispositivi'] = {}
  for (const v of [...tutte].sort((x, y) => x.inizio - y.inizio)) {
    const d = (dispositivi[v.utente] ??= { telefono: 0, desktop: 0, schermi: [] })
    if (v.dispositivo) d[v.dispositivo]++
    const pv = v._eventi.find((e) => e.type === 'pageview' && num(e.meta?.w) !== null && num(e.meta?.h) !== null)
    const s = pv ? `${pv.meta!.w}x${pv.meta!.h}` : null
    if (s && !d.schermi.includes(s) && d.schermi.length < MAX_SCHERMI) d.schermi.push(s)
  }
  for (const k of Object.keys(dispositivi)) if (!dispositivi[k].telefono && !dispositivi[k].desktop && !dispositivi[k].schermi.length) delete dispositivi[k]

  // Percorsi: terne di azioni consecutive, contate una volta per visita.
  const terne = new Map<string, { sequenza: [string, string, string]; visite: number; utenti: Set<string> }>()
  for (const v of tutte) {
    const viste = new Set<string>()
    for (let i = 0; i + 2 < v._azioni.length; i++) {
      const sequenza = [v._azioni[i], v._azioni[i + 1], v._azioni[i + 2]] as [string, string, string]
      const k = sequenza.join('\u0000')
      if (viste.has(k)) continue
      viste.add(k)
      const t = terne.get(k) ?? { sequenza, visite: 0, utenti: new Set<string>() }
      t.visite++; t.utenti.add(v.utente); terne.set(k, t)
    }
  }
  const percorsi = [...terne.values()].filter((t) => t.visite >= 2)
    .map((t) => ({ sequenza: t.sequenza, n: t.visite, utenti: t.utenti.size }))
    .sort(perN((t) => t.sequenza.join(' → '))).slice(0, MAX_PERCORSI)

  // Campi: per visita e campo, ogni invio è una bozza inviata; una bozza è abbandonata se la visita
  // finisce con testo non inviato. Come nel cliente, la digitazione dopo un invio continua la bozza
  // già inviata (un seme che salva a ogni tasto) se nel frattempo non c'è stato un click e non sono
  // passati 3 s dall'ultima digitazione; altrimenti apre una bozza nuova.
  const campiMap = new Map<string, Uso['campi'][number]>()
  for (const v of tutte) {
    const stato = new Map<string, { inviata: boolean; len: number; t: number; click: boolean }>()
    const scritti = new Set<string>()
    for (const e of v._eventi) {
      if (e.type === 'click') { for (const st of stato.values()) st.click = true; continue }
      if (e.type !== 'input' && e.type !== 'invio') continue
      const c = campiMap.get(e.selector) ?? { selettore: e.selector, scritte: 0, inviate: 0, abbandonate: 0, perUtente: {} }
      campiMap.set(e.selector, c)
      const pu = (c.perUtente[v.utente] ??= { inviate: 0, abbandonate: 0 })
      const st = stato.get(e.selector)
      if (e.type === 'invio') {
        c.inviate++; pu.inviate++
        if (st) st.inviata = true; else stato.set(e.selector, { inviata: true, len: 0, t: e.ts, click: false })
        continue
      }
      scritti.add(e.selector)
      if (st && st.inviata && !st.click && e.ts - st.t <= INVIO_SALVATO_MS) { st.len = e.len; st.t = e.ts }
      else stato.set(e.selector, { inviata: false, len: e.len, t: e.ts, click: false })
    }
    for (const sel of scritti) campiMap.get(sel)!.scritte++
    for (const [sel, st] of stato) {
      if (st.inviata || st.len <= 0) continue
      const c = campiMap.get(sel)!
      c.abbandonate++; c.perUtente[v.utente].abbandonate++
    }
  }
  const campi = [...campiMap.values()].sort((a, b) => b.scritte - a.scritte || a.selettore.localeCompare(b.selettore)).slice(0, MAX_CAMPI)

  // Trascinamenti.
  const drag = evs.filter((e) => e.type === 'drag')
  const perSel = new Map<string, { n: number; utenti: Set<string>; distanze: number[] }>()
  for (const e of drag) {
    const s = perSel.get(e.selector) ?? { n: 0, utenti: new Set<string>(), distanze: [] }
    s.n++; s.utenti.add(e.user)
    const x2 = num(e.meta?.x2), y2 = num(e.meta?.y2)
    if (e.x !== null && e.y !== null && x2 !== null && y2 !== null) s.distanze.push(Math.hypot(x2 - e.x, y2 - e.y))
    perSel.set(e.selector, s)
  }
  const media = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0)
  const trascinamenti = {
    totale: drag.length,
    utenti: new Set(drag.map((e) => e.user)).size,
    perSelettore: [...perSel.entries()]
      .map(([selettore, s]) => ({ selettore, n: s.n, utenti: s.utenti.size, distanzaMedia: media(s.distanze) }))
      .sort(perN((s) => s.selettore)).slice(0, MAX_TRASCINATI),
  }

  // Esitazioni: dove si interrompono le pause.
  const pause = evs.filter((e) => e.type === 'pausa')
  const perPausa = new Map<string, { n: number; utenti: Set<string>; ms: number[] }>()
  for (const e of pause) {
    const s = perPausa.get(e.selector) ?? { n: 0, utenti: new Set<string>(), ms: [] }
    s.n++; s.utenti.add(e.user)
    const ms = num(e.meta?.ms)
    if (ms !== null) s.ms.push(ms)
    perPausa.set(e.selector, s)
  }
  const esitazioni = [...perPausa.entries()]
    .map(([selettore, s]) => ({ selettore, n: s.n, utenti: s.utenti.size, msMedi: media(s.ms) }))
    .sort(perN((s) => s.selettore)).slice(0, MAX_ESITAZIONI)

  return {
    visite, visiteTotali: tutte.length, dispositivi, percorsi, campi, trascinamenti,
    esitazioni, esitazioniTotali: pause.length,
  }
}
