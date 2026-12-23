import type { Client } from '@libsql/client'
import type { Caratteristica } from './segmenti'
import { DOC_SENZA_SONDA, ID_SONDA } from './sonda'

/**
 * La storia di un ramo per l'agente notturno: tutta la sua vita fino a stanotte, non la sola finestra.
 * In una notte passano poche persone: ciò che cresce lentamente, un elemento che nessuno usa più e
 * soprattutto una differenza tra gruppi si vedono solo sommando le notti. Contiene numeri e documenti,
 * mai giudizi: cosa significhino lo decide l'agente.
 */

export const MAX_NOTTI = 60
export const MAX_PERSONE = 60
export const MAX_ELEMENTI = 60
export const MAX_DOCUMENTI = 200 // per collezione, i più recenti
export const MAX_TESTO = 300 // caratteri per campo di testo
const TELEFONO_MAX_PX = 600

type Uso = { n: number; persone: number }
export type StoriaRamo = {
  /** Notti in tutto; `notti` riporta le ultime MAX_NOTTI. */
  nottiTotali: number
  notti: {
    notte: number; a: number; inCorso: boolean; generazione: number | null
    sessioni: number; persone: number; documenti: Record<string, number>
  }[]
  elementi: {
    selettore: string; n: number; persone: number; notti: number
    primaGenerazione: number | null; ultimaGenerazione: number | null; nStanotte: number
  }[]
  personeTotali: number
  persone: {
    utente: string; notti: number; ultimaNotte: number; telefono: number; desktop: number
    click: number; documenti: Record<string, number>; demografia: Partial<Record<Caratteristica, string>>
  }[]
  gruppi: Partial<Record<Caratteristica, Record<string, {
    persone: number; notti: number; click: Record<string, Uso>
    documenti: Record<string, Uso & { lunghezzaMedia: number }>
  }>>>
  documenti: {
    collezione: string; totale: number
    elenco: { id: string; notte: number; autore: string | null; dati: unknown }[]
  }[]
}

type Ev = { sessione: string; utente: string; tipo: string; selettore: string; gen: number | null; sw: number | null; notte: number }
type Doc = { collezione: string; id: string; autore: string | null; dati: unknown; notte: number }

const distinti = <T>(xs: T[]) => new Set(xs).size

function raggruppa<T>(xs: T[], chiave: (x: T) => string): [string, T[]][] {
  const m = new Map<string, T[]>()
  for (const x of xs) { const k = chiave(x); const l = m.get(k); if (l) l.push(x); else m.set(k, [x]) }
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b))
}

function conta(xs: Doc[]): Record<string, number> {
  return Object.fromEntries(raggruppa(xs, (d) => d.collezione).map(([k, l]) => [k, l.length]))
}

function testi(dati: unknown): string[] {
  return dati && typeof dati === 'object' ? Object.values(dati).filter((v): v is string => typeof v === 'string') : []
}

function accorcia(dati: unknown): unknown {
  if (!dati || typeof dati !== 'object' || Array.isArray(dati)) return dati
  return Object.fromEntries(Object.entries(dati).map(([k, v]) =>
    [k, typeof v === 'string' && v.length > MAX_TESTO ? `${v.slice(0, MAX_TESTO)}…` : v]))
}

export async function storiaRamo(
  db: Client, ramo: string, { da, a, segmenti }: { da: number; a: number; segmenti: readonly Caratteristica[] },
): Promise<StoriaRamo> {
  const nato = Number((await db.execute({ sql: 'SELECT created_at FROM branches WHERE id = ?', args: [ramo] })).rows[0]?.created_at ?? 0)
  const chiuse = (await db.execute({ sql: 'SELECT a FROM cicli WHERE a <= ? AND a >= ? ORDER BY a', args: [da, nato] })).rows.map((r) => Number(r.a))
  const fini = [...new Set([...chiuse, a])]
  const notteDi = (t: number) => { const i = fini.findIndex((f) => t <= f); return i + 1 }

  const eventi: Ev[] = (await db.execute({
    sql: `SELECT session_id, user_id, type, selector, generation, created_at,
                 CASE WHEN type = 'pageview' THEN meta END AS meta
          FROM events WHERE branch_id = ? AND created_at <= ? AND user_id NOT IN ${ID_SONDA} ORDER BY created_at`,
    args: [ramo, a],
  })).rows.map((r) => {
    let sw: number | null = null
    try { const m = JSON.parse(String(r.meta)); if (m && typeof m.sw === 'number') sw = m.sw } catch { /* meta non valido */ }
    return {
      sessione: String(r.session_id), utente: String(r.user_id), tipo: String(r.type), selettore: String(r.selector ?? ''),
      gen: r.generation === null ? null : Number(r.generation), sw, notte: notteDi(Number(r.created_at)),
    }
  })
  const docs: Doc[] = (await db.execute({
    sql: `SELECT collezione, id, dati, creato_a, CASE WHEN autore_utente IN ${ID_SONDA} THEN NULL ELSE autore_utente END AS autore
          FROM documenti WHERE ramo = ? AND creato_a <= ? AND ${DOC_SENZA_SONDA} ORDER BY creato_a, id`,
    args: [ramo, a],
  })).rows.map((r) => {
    let dati: unknown = null
    try { dati = JSON.parse(String(r.dati)) } catch { /* dati illeggibili */ }
    return {
      collezione: String(r.collezione), id: String(r.id), autore: r.autore === null ? null : String(r.autore), dati,
      notte: notteDi(Number(r.creato_a)),
    }
  })
  const demo = new Map((await db.execute('SELECT id, sex, age_band, education, profession FROM users')).rows.map((r) => [String(r.id), r]))
  const click = eventi.filter((e) => e.tipo === 'click')
  const generazioni = (l: Ev[]) => l.map((e) => e.gen).filter((g): g is number => g !== null)
  const usoClick = (l: Ev[]) => Object.fromEntries(raggruppa(l, (e) => e.selettore)
    .map(([k, x]) => [k, { n: x.length, persone: distinti(x.map((e) => e.utente)) }] as const)
    .sort(([, x], [, y]) => y.n - x.n).slice(0, MAX_ELEMENTI))

  const gruppi: StoriaRamo['gruppi'] = {}
  const presenti = new Set(eventi.map((e) => e.utente))
  for (const c of segmenti) {
    gruppi[c] = Object.fromEntries(raggruppa([...presenti].filter((u) => demo.has(u)), (u) => String(demo.get(u)![c])).map(([valore, utenti]) => {
      const dentro = new Set(utenti)
      const loro = docs.filter((d) => d.autore !== null && dentro.has(d.autore))
      return [valore, {
        persone: utenti.length,
        notti: distinti(eventi.filter((e) => dentro.has(e.utente)).map((e) => e.notte)),
        click: usoClick(click.filter((e) => dentro.has(e.utente))),
        documenti: Object.fromEntries(raggruppa(loro, (d) => d.collezione).map(([k, l]) => [k, {
          n: l.length, persone: distinti(l.map((d) => d.autore)),
          lunghezzaMedia: Math.round(l.reduce((s, d) => s + testi(d.dati).join('').length, 0) / l.length),
        }])),
      }]
    }))
  }

  const persone = raggruppa(eventi, (e) => e.utente).map(([utente, l]) => {
    const schermi = l.filter((e) => e.sw !== null)
    const d = demo.get(utente)
    return {
      utente, notti: distinti(l.map((e) => e.notte)), ultimaNotte: Math.max(...l.map((e) => e.notte)),
      telefono: schermi.filter((e) => e.sw! <= TELEFONO_MAX_PX).length, desktop: schermi.filter((e) => e.sw! > TELEFONO_MAX_PX).length,
      click: l.filter((e) => e.tipo === 'click').length, documenti: conta(docs.filter((x) => x.autore === utente)),
      demografia: Object.fromEntries(d ? segmenti.map((c) => [c, String(d[c])]) : []),
    }
  }).sort((x, y) => y.notti - x.notti || y.click - x.click || x.utente.localeCompare(y.utente))

  return {
    nottiTotali: fini.length,
    notti: fini.map((fine, i) => {
      const l = eventi.filter((e) => e.notte === i + 1)
      const g = generazioni(l)
      return {
        notte: i + 1, a: fine, inCorso: fine === a, generazione: g.length ? Math.max(...g) : null,
        sessioni: distinti(l.map((e) => e.sessione)), persone: distinti(l.map((e) => e.utente)),
        documenti: conta(docs.filter((d) => d.notte === i + 1)),
      }
    }).slice(-MAX_NOTTI),
    elementi: raggruppa(click, (e) => e.selettore).map(([selettore, l]) => {
      const g = generazioni(l)
      return {
        selettore, n: l.length, persone: distinti(l.map((e) => e.utente)), notti: distinti(l.map((e) => e.notte)),
        primaGenerazione: g.length ? Math.min(...g) : null, ultimaGenerazione: g.length ? Math.max(...g) : null,
        nStanotte: l.filter((e) => e.notte === fini.length).length,
      }
    }).sort((x, y) => y.n - x.n || x.selettore.localeCompare(y.selettore)).slice(0, MAX_ELEMENTI),
    personeTotali: persone.length,
    persone: persone.slice(0, MAX_PERSONE),
    gruppi,
    documenti: raggruppa(docs, (d) => d.collezione).map(([collezione, l]) => ({
      collezione, totale: l.length,
      elenco: l.slice(-MAX_DOCUMENTI).map((d) => ({ id: d.id, notte: d.notte, autore: d.autore, dati: accorcia(d.dati) })),
    })),
  }
}
