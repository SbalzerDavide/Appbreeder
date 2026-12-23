import { describe, it, expect } from 'vitest'
import { riassumiUso, type EventoUso } from '@/lib/ciclo/uso'

let n = 0
/** Un evento: `v` è l'id di visita (meta.v); senza `v` è un evento vecchio. */
function e(p: Partial<EventoUso> & { v?: string; m?: Record<string, unknown> }): EventoUso {
  const ts = p.ts ?? 1000 + n
  const meta = p.v === undefined && !p.m ? null : { ...(p.v === undefined ? {} : { v: p.v }), ...(p.m ?? {}) }
  return {
    session: p.session ?? 's1', user: p.user ?? 'u1', type: p.type ?? 'click', selector: p.selector ?? '',
    ts, seq: p.seq ?? n++, at: p.at ?? ts, len: p.len ?? 0, x: p.x ?? null, y: p.y ?? null, meta,
  }
}
const pv = (v: string, sw: number, extra: Partial<EventoUso> = {}) =>
  e({ type: 'pageview', v, m: { sw, w: sw, h: sw === 390 ? 844 : 800 }, ...extra })

describe('riassumiUso: visite', () => {
  it('una visita per meta.v, con dispositivo, prime azioni (un input per campo) e ultima azione', () => {
    const u = riassumiUso([
      pv('a', 390, { ts: 100 }),
      e({ v: 'a', selector: '#a', ts: 110 }),
      e({ v: 'a', type: 'input', selector: '#c', len: 1, ts: 120 }),
      e({ v: 'a', type: 'input', selector: '#c', len: 2, ts: 121 }),
      e({ v: 'a', type: 'drag', selector: '.g', ts: 130 }),
      e({ v: 'a', type: 'invio', selector: '#c', ts: 140 }),
      e({ v: 'a', type: 'scroll', ts: 150 }), e({ v: 'a', type: 'scroll', ts: 151 }),
      e({ v: 'a', type: 'heartbeat', ts: 160 }),
      pv('b', 1280, { ts: 5000 }), e({ v: 'b', selector: '#z', ts: 5100 }),
    ])
    expect(u.visiteTotali).toBe(2)
    const [b, a] = u.visite // dalla più recente
    expect(a).toMatchObject({
      visita: 'a', sessione: 's1', utente: 'u1', inizio: 100, ms: 60, azioni: 5, dispositivo: 'telefono',
      prime: ['click #a', 'input #c', 'drag .g', 'invio #c', 'scroll'], ultima: 'scroll',
    })
    expect(b).toMatchObject({ visita: 'b', dispositivo: 'desktop', azioni: 1, prime: ['click #z'], ultima: 'click #z' })
  })

  it('eventi vecchi senza meta.v: la visita cambia quando seq riparte; dispositivo null; anche mescolati ai nuovi', () => {
    const u = riassumiUso([
      e({ type: 'pageview', seq: 0, ts: 100 }), e({ selector: '#a', seq: 1, ts: 110 }),
      e({ type: 'pageview', seq: 0, ts: 200 }), e({ selector: '#b', seq: 1, ts: 210 }),
      pv('n', 390, { ts: 300, seq: 0 }), e({ v: 'n', selector: '#c', ts: 310, seq: 1 }),
    ])
    expect(u.visiteTotali).toBe(3)
    expect(u.visite.map((v) => [v.prime, v.dispositivo])).toEqual([
      [['click #c'], 'telefono'], [['click #b'], null], [['click #a'], null],
    ])
  })

  it('al massimo 60 visite, le più recenti', () => {
    const evs: EventoUso[] = []
    for (let i = 0; i < 70; i++) evs.push(pv('v' + i, 1280, { ts: 1000 * i }))
    const u = riassumiUso(evs)
    expect(u.visite).toHaveLength(60)
    expect(u.visiteTotali).toBe(70)
    expect(u.visite[0].visita).toBe('v69')
  })
})

describe('riassumiUso: dispositivi', () => {
  it('visite per dispositivo e schermi distinti per persona, al massimo 3', () => {
    const u = riassumiUso([
      pv('a', 390, { ts: 1 }), pv('b', 1280, { ts: 2 }), pv('c', 1280, { ts: 3 }),
      e({ type: 'pageview', v: 'd', m: { sw: 1440, w: 1440, h: 900 }, ts: 4 }),
      e({ type: 'pageview', v: 'f', m: { sw: 1920, w: 1920, h: 1080 }, ts: 5 }),
      pv('x', 390, { ts: 6, user: 'u2', session: 's2' }),
    ])
    expect(u.dispositivi.u1).toEqual({ telefono: 1, desktop: 4, schermi: ['390x844', '1280x800', '1440x900'] })
    expect(u.dispositivi.u2).toEqual({ telefono: 1, desktop: 0, schermi: ['390x844'] })
  })
})

describe('riassumiUso: percorsi', () => {
  it('sequenze di 3 azioni viste in almeno 2 visite, con persone distinte', () => {
    const visita = (v: string, user: string, t: number) => [
      e({ v, user, session: user, selector: '#a', ts: t }),
      e({ v, user, session: user, type: 'input', selector: '#c', len: 1, ts: t + 1 }),
      e({ v, user, session: user, type: 'invio', selector: '#c', ts: t + 2 }),
    ]
    const u = riassumiUso([...visita('a', 'u1', 0), ...visita('b', 'u2', 100), e({ v: 'z', selector: '#q', ts: 200 }), e({ v: 'z', selector: '#r', ts: 201 }), e({ v: 'z', selector: '#s', ts: 202 })])
    expect(u.percorsi).toEqual([{ sequenza: ['click #a', 'input #c', 'invio #c'], n: 2, utenti: 2 }])
  })

  it('al massimo 15', () => {
    const evs: EventoUso[] = []
    for (const v of ['a', 'b']) for (let i = 0; i < 20; i++) evs.push(e({ v, selector: '#e' + i, ts: (v === 'a' ? 0 : 1000) + i }))
    expect(riassumiUso(evs).percorsi).toHaveLength(15)
  })
})

describe('riassumiUso: campi', () => {
  it('inviate, abbandonate e scritte, per persona', () => {
    const u = riassumiUso([
      // visita 1: scritto e inviato
      e({ v: '1', type: 'input', selector: '#c', len: 4, ts: 1 }), e({ v: '1', type: 'invio', selector: '#c', ts: 2 }),
      // visita 2: scritto e lasciato
      e({ v: '2', user: 'u2', session: 's2', type: 'input', selector: '#c', len: 3, ts: 10 }),
      // visita 3: scritto, click su invia, inviato, poi riscritto e lasciato
      e({ v: '3', type: 'input', selector: '#c', len: 2, ts: 20 }), e({ v: '3', selector: '#invia', ts: 21 }),
      e({ v: '3', type: 'invio', selector: '#c', ts: 21 }), e({ v: '3', type: 'input', selector: '#c', len: 2, ts: 22 }),
      // visita 4: scritto e cancellato a mano (ultimo input vuoto): né inviato né abbandonato
      e({ v: '4', type: 'input', selector: '#c', len: 3, ts: 30 }), e({ v: '4', type: 'input', selector: '#c', len: 0, ts: 31 }),
    ])
    expect(u.campi).toEqual([{
      selettore: '#c', scritte: 4, inviate: 2, abbandonate: 2,
      perUtente: { u1: { inviate: 2, abbandonate: 1 }, u2: { inviate: 0, abbandonate: 1 } },
    }])
  })
})

describe('riassumiUso: campi salvati a ogni tasto', () => {
  it('la digitazione che continua dopo un salvataggio (senza click, entro 3 s) non è abbandonata', () => {
    const u = riassumiUso([
      e({ v: '1', type: 'input', selector: '#n', len: 1, ts: 0 }), e({ v: '1', type: 'invio', selector: '#n', ts: 1 }),
      e({ v: '1', type: 'input', selector: '#n', len: 2, ts: 200 }), e({ v: '1', type: 'input', selector: '#n', len: 3, ts: 400 }),
    ])
    expect(u.campi[0]).toMatchObject({ inviate: 1, abbandonate: 0 })
  })
  it('dopo 3 s senza scrivere la digitazione è una bozza nuova: se non si invia è abbandonata', () => {
    const u = riassumiUso([
      e({ v: '1', type: 'input', selector: '#n', len: 1, ts: 0 }), e({ v: '1', type: 'invio', selector: '#n', ts: 1 }),
      e({ v: '1', type: 'input', selector: '#n', len: 2, ts: 5000 }),
    ])
    expect(u.campi[0]).toMatchObject({ inviate: 1, abbandonate: 1 })
  })
})

describe('riassumiUso: campi, tetto', () => {
  it('al massimo 15 campi, i più scritti', () => {
    const evs: EventoUso[] = []
    for (let i = 0; i < 20; i++) for (let k = 0; k <= i; k++) evs.push(e({ v: 'v' + i + '-' + k, type: 'input', selector: '#f' + i, len: 1 }))
    const c = riassumiUso(evs).campi
    expect(c).toHaveLength(15)
    expect(c[0].selettore).toBe('#f19')
  })
})

describe('riassumiUso: trascinamenti', () => {
  it('totale, persone e distanza media per selettore', () => {
    const d = (user: string, ts: number) => e({ v: 'a' + user, user, session: user, type: 'drag', selector: '.g', ts, m: { x2: 30, y2: 40 } })
    const u = riassumiUso([
      { ...d('u1', 1), x: 0, y: 0 } as EventoUso, { ...d('u1', 2), x: 0, y: 0 } as EventoUso, { ...d('u2', 3), x: 0, y: 0 } as EventoUso,
    ])
    expect(u.trascinamenti).toEqual({ totale: 3, utenti: 2, perSelettore: [{ selettore: '.g', n: 3, utenti: 2, distanzaMedia: 50 }] })
  })

  it('al massimo 20 selettori', () => {
    const evs: EventoUso[] = []
    for (let i = 0; i < 25; i++) evs.push({ ...e({ v: 'a', type: 'drag', selector: '#g' + i, m: { x2: 10, y2: 0 } }), x: 0, y: 0 } as EventoUso)
    const t = riassumiUso(evs).trascinamenti
    expect(t.totale).toBe(25)
    expect(t.perSelettore).toHaveLength(20)
  })
})

describe('riassumiUso: esitazioni', () => {
  it('dove si interrompono le pause, con durata media; al massimo 10', () => {
    const p = (sel: string, ms: number, user = 'u1') => e({ v: 'a', user, type: 'pausa', selector: sel, m: { ms } })
    const evs = [p('#b', 9000), p('#b', 11000, 'u2')]
    for (let i = 0; i < 12; i++) evs.push(p('#x' + i, 8000))
    const u = riassumiUso(evs)
    expect(u.esitazioni[0]).toEqual({ selettore: '#b', n: 2, utenti: 2, msMedi: 10000 })
    expect(u.esitazioni).toHaveLength(10)
    expect(u.esitazioniTotali).toBe(14)
  })

  it('una pausa non è un\'azione della visita', () => {
    const u = riassumiUso([e({ v: 'a', type: 'pausa', selector: '#b', m: { ms: 9000 } }), e({ v: 'a', selector: '#b' })])
    expect(u.visite[0]).toMatchObject({ azioni: 1, prime: ['click #b'] })
  })
})
