import fs from 'node:fs'
import path from 'node:path'
import type { Client } from '@libsql/client'
import { dirRami } from '@/lib/kernel/semi/percorsi'
import { caricaLibrerie } from '@/lib/kernel/semi/librerie'
import { validaSeme, type Dichiarazione } from '@/lib/kernel/semi/validatore'
import { DOC_SENZA_SONDA, ID_SONDA, SONDA } from './sonda'
import { storiaRamo, type StoriaRamo } from './storia'
import { segmentiFork, type Caratteristica } from './segmenti'
import { riassumiUso, type EventoUso, type Uso } from './uso'

export type Demografia = { sex: string; age_band: string; education: string; profession: string }
/** La demografia che l'agente vede: solo le caratteristiche attive (`CICLO_SEGMENTI_FORK`). */
export type DemografiaVisibile = Partial<Demografia>

export type EstrattoRamo = Uso & {
  id: string
  generazione: number
  sessioni: number
  utenti: number
  sopraSoglia: boolean
  ultimaSessione: number | null
  dichiarazione: Dichiarazione | null
  /** `perUtente`: click per persona (id interno), per segmentare il comportamento. */
  click: { selettore: string; testo: string; n: number; utenti: number; perUtente: Record<string, number> }[]
  bozze: { sessione: string; utente: string; selettore: string; testo: string; len: number }[]
  scroll: { sessione: string; max: number }[]
  durate: { sessione: string; ms: number }[]
  errori: { testo: string; n: number }[]
  frustrazione: { rageClick: { selettore: string; sessione: string }[]; sessioniBrevi: number }
  /** Persona (id interno) di ogni sessione del ramo: segmenta durate, scroll e frustrazione. */
  utenteSessione: Record<string, string>
  demografia: Record<string, DemografiaVisibile>
  /** Caratteristiche su cui si può forkare; vuoto = fork spento. */
  segmentiFork: Caratteristica[]
  /**
   * `ultimi`: `{ id, creato_a, autore, modificato_da, modificato_a, dati }`, dal più recente per ultima
   * attività. `autore` e `modificato_da` sono id interni; null se è la sonda (o nessuno).
   */
  documenti: { collezione: string; totale: number; nuovi: number; campi: string[]; ultimi: unknown[] }[]
}

export type Estratto = {
  da: number; a: number; rami: EstrattoRamo[]; lobby: Record<string, number>; segmentiFork: Caratteristica[]
  /** Tutta la vita di ogni ramo fino a stanotte, scritta in `storia-<id>.json`. */
  storie: Record<string, StoriaRamo>
}

const SOGLIA_SESSIONI = 3
const SOGLIA_UTENTI = 2
const RAGE_CLICK_N = 5
const RAGE_CLICK_MS = 5000
const SESSIONE_BREVE_MS = 15000
const MAX_ULTIMI = 20

type Ev = EventoUso & { branch: string | null; text: string | null; path: string | null }

function leggiDichiarazione(id: string): Dichiarazione | null {
  const file = path.join(dirRami(), id, 'index.html')
  if (!fs.existsSync(file)) return null
  return validaSeme(fs.readFileSync(file, 'utf8'), caricaLibrerie()).dichiarazione
}

function metaLen(meta: unknown, testo: string | null): number {
  try {
    const m = typeof meta === 'string' ? JSON.parse(meta) : null
    if (m && typeof m.len === 'number') return m.len
  } catch { /* meta non valido */ }
  return testo?.length ?? 0
}

function leggiMeta(meta: unknown): Record<string, unknown> | null {
  try {
    const m = typeof meta === 'string' ? JSON.parse(meta) : null
    return m && typeof m === 'object' && !Array.isArray(m) ? m : null
  } catch { return null }
}

/** Ordine cronologico di un evento: tempo del client (o del server), poi seq, poi arrivo. */
function cmp(a: Ev, b: Ev): number {
  return a.ts - b.ts || a.seq - b.seq || a.at - b.at
}

function raggruppa<T>(xs: T[], chiave: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>()
  for (const x of xs) {
    const k = chiave(x)
    const l = m.get(k)
    if (l) l.push(x); else m.set(k, [x])
  }
  return m
}

async function leggiEventi(db: Client, sql: string, args: (string | number)[]): Promise<Ev[]> {
  const r = await db.execute({ sql, args })
  return r.rows.map((row) => ({
    session: String(row.session_id), user: String(row.user_id),
    branch: row.branch_id === null ? null : String(row.branch_id), type: String(row.type),
    selector: row.selector === null ? '' : String(row.selector),
    text: row.text === null ? null : String(row.text),
    path: row.path === null ? null : String(row.path),
    len: metaLen(row.meta, row.text === null ? null : String(row.text)),
    x: row.x === null || row.x === undefined ? null : Number(row.x),
    y: row.y === null || row.y === undefined ? null : Number(row.y),
    meta: leggiMeta(row.meta),
    ts: Number(row.client_ts ?? row.created_at), seq: Number(row.seq ?? 0), at: Number(row.created_at),
  }))
}

const COLONNE = `e.session_id, e.user_id, e.branch_id, e.type, e.selector, e.text, e.x, e.y, e.path, e.meta, e.client_ts, e.seq, e.created_at`
const SENZA_SONDA = `e.user_id NOT IN (SELECT id FROM users WHERE nickname = '${SONDA}')`

async function documentiRamo(db: Client, ramo: string, da: number, a: number): Promise<EstrattoRamo['documenti']> {
  const colls = await db.execute({
    sql: `SELECT collezione, COUNT(*) AS totale, SUM(CASE WHEN creato_a > ? AND creato_a <= ? THEN 1 ELSE 0 END) AS nuovi
          FROM documenti WHERE ramo = ? AND ${DOC_SENZA_SONDA} GROUP BY collezione ORDER BY collezione`,
    args: [da, a, ramo],
  })
  const out: EstrattoRamo['documenti'] = []
  for (const c of colls.rows) {
    const collezione = String(c.collezione)
    const ult = await db.execute({
      sql: `SELECT id, dati, creato_a, modificato_a,
                   CASE WHEN autore_utente IN ${ID_SONDA} THEN NULL ELSE autore_utente END AS autore,
                   CASE WHEN modificato_da_utente IN ${ID_SONDA} THEN NULL ELSE modificato_da_utente END AS modificato_da
            FROM documenti WHERE ramo = ? AND collezione = ? AND ${DOC_SENZA_SONDA}
            ORDER BY MAX(creato_a, COALESCE(modificato_a, 0)) DESC, id DESC LIMIT ${MAX_ULTIMI}`,
      args: [ramo, collezione],
    })
    const campi = new Set<string>()
    const ultimi = ult.rows.map((r) => {
      let dati: unknown = null
      try { dati = JSON.parse(String(r.dati)) } catch { /* dati illeggibili */ }
      if (dati && typeof dati === 'object' && !Array.isArray(dati)) for (const k of Object.keys(dati)) campi.add(k)
      return {
        id: String(r.id),
        creato_a: Number(r.creato_a),
        autore: r.autore === null ? null : String(r.autore),
        modificato_da: r.modificato_da === null ? null : String(r.modificato_da),
        modificato_a: r.modificato_a === null ? null : Number(r.modificato_a),
        dati,
      }
    })
    out.push({ collezione, totale: Number(c.totale), nuovi: Number(c.nuovi ?? 0), campi: [...campi], ultimi })
  }
  return out
}

function costruisciRamo(
  id: string, generazione: number, ultimaSessione: number | null, evs: Ev[],
  demo: Map<string, Demografia>, segmenti: Caratteristica[],
): Omit<EstrattoRamo, 'documenti'> {
  const sessioni = new Set(evs.map((e) => e.session))
  const utenti = new Set(evs.map((e) => e.user))

  const click = [...raggruppa(evs.filter((e) => e.type === 'click'), (e) => `${e.selector}\u0000${e.text ?? ''}`).values()]
    .map((l) => {
      const perUtente: Record<string, number> = {}
      for (const e of [...l].sort((x, y) => x.user.localeCompare(y.user))) perUtente[e.user] = (perUtente[e.user] ?? 0) + 1
      return { selettore: l[0].selector, testo: l[0].text ?? '', n: l.length, utenti: Object.keys(perUtente).length, perUtente }
    })
    .sort((x, y) => y.n - x.n || x.selettore.localeCompare(y.selettore))

  const bozze = [...raggruppa(evs.filter((e) => e.type === 'input'), (e) => `${e.session}\u0000${e.selector}`).values()]
    .map((l) => {
      const u = [...l].sort(cmp)[l.length - 1]
      return { sessione: u.session, utente: u.user, selettore: u.selector, testo: u.text ?? '', len: u.len }
    })
    .sort((x, y) => x.sessione.localeCompare(y.sessione) || x.selettore.localeCompare(y.selettore))

  const scroll = [...raggruppa(evs.filter((e) => e.type === 'scroll'), (e) => e.session).entries()]
    .map(([sessione, l]) => ({ sessione, max: Math.max(...l.map((e) => Number(e.text) || 0)) }))
    .sort((x, y) => x.sessione.localeCompare(y.sessione))

  const perSessione = raggruppa(evs, (e) => e.session)
  const durate = [...perSessione.entries()]
    .map(([sessione, l]) => ({ sessione, ms: Math.max(...l.map((e) => e.ts)) - Math.min(...l.map((e) => e.ts)) }))
    .sort((x, y) => x.sessione.localeCompare(y.sessione))

  const errori = [...raggruppa(evs.filter((e) => e.type === 'error'), (e) => e.text ?? '').entries()]
    .map(([testo, l]) => ({ testo, n: l.length }))
    .sort((x, y) => y.n - x.n || x.testo.localeCompare(y.testo))

  const rageClick: { selettore: string; sessione: string }[] = []
  for (const [chiave, l] of raggruppa(evs.filter((e) => e.type === 'click'), (e) => `${e.session}\u0000${e.selector}`)) {
    const ts = l.map((e) => e.ts).sort((x, y) => x - y)
    for (let i = 0; i + RAGE_CLICK_N - 1 < ts.length; i++) {
      if (ts[i + RAGE_CLICK_N - 1] - ts[i] <= RAGE_CLICK_MS) {
        const [sessione, selettore] = chiave.split('\u0000')
        rageClick.push({ selettore, sessione })
        break
      }
    }
  }
  rageClick.sort((x, y) => x.sessione.localeCompare(y.sessione) || x.selettore.localeCompare(y.selettore))

  const utenteSessione: Record<string, string> = {}
  for (const [s, l] of [...perSessione.entries()].sort(([x], [y]) => x.localeCompare(y))) utenteSessione[s] = l[0].user

  const demografia: Record<string, DemografiaVisibile> = {}
  for (const u of [...utenti].sort()) {
    const d = demo.get(u)
    if (!d) continue
    const visibile: DemografiaVisibile = {}
    for (const c of segmenti) visibile[c] = d[c]
    demografia[u] = visibile
  }

  return {
    id, generazione, sessioni: sessioni.size, utenti: utenti.size,
    sopraSoglia: sessioni.size >= SOGLIA_SESSIONI && utenti.size >= SOGLIA_UTENTI,
    ultimaSessione, dichiarazione: leggiDichiarazione(id),
    click, bozze, scroll, durate, errori,
    frustrazione: { rageClick, sessioniBrevi: durate.filter((d) => d.ms < SESSIONE_BREVE_MS).length },
    utenteSessione, demografia, segmentiFork: [...segmenti],
    ...riassumiUso(evs),
  }
}

/**
 * Estrae i segnali della finestra (da, a] di telemetria e documenti, rami vivi, sonda esclusa.
 * `segmenti`: caratteristiche demografiche visibili all'agente e ammesse per il fork; di default
 * quelle di `CICLO_SEGMENTI_FORK` (lancia se la variabile ha un valore non valido).
 * Non scrive nulla e non chiude la finestra (`chiudiFinestra`, a notte finita). Lo schema deve
 * esistere (`initSchema`, idempotente: lo chiamano le CLI del ciclo).
 */
export async function estraiFinestra(
  db: Client, { da, a, segmenti = segmentiFork() }: { da: number; a: number; segmenti?: Caratteristica[] },
): Promise<Estratto> {
  const rami = (await db.execute(`SELECT id, current_generation FROM branches WHERE status = 'alive' ORDER BY id`)).rows
  const demo = new Map<string, Demografia>()
  for (const r of (await db.execute(`SELECT id, sex, age_band, education, profession FROM users WHERE nickname != '${SONDA}'`)).rows) {
    demo.set(String(r.id), { sex: String(r.sex), age_band: String(r.age_band), education: String(r.education), profession: String(r.profession) })
  }
  const eventi = await leggiEventi(
    db,
    `SELECT ${COLONNE} FROM events e WHERE e.created_at > ? AND e.created_at <= ? AND ${SENZA_SONDA}`,
    [da, a],
  )
  const ultime = new Map<string, number>()
  for (const r of (await db.execute(
    `SELECT e.branch_id, MAX(e.created_at) AS m FROM events e WHERE e.branch_id IS NOT NULL AND ${SENZA_SONDA} GROUP BY e.branch_id`,
  )).rows) ultime.set(String(r.branch_id), Number(r.m))

  const perRamo = raggruppa(eventi.filter((e) => e.branch !== null), (e) => e.branch as string)
  const lobby: Record<string, number> = {}
  for (const r of rami) lobby[String(r.id)] = 0
  // Lobby: sessioni in cui il primo pageview su /b/<id> segue un pageview su /lobby.
  for (const l of raggruppa(eventi.filter((e) => e.type === 'pageview'), (e) => e.session).values()) {
    l.sort((x, y) => x.at - y.at || x.ts - y.ts || x.seq - y.seq)
    const visti = new Set<string>()
    let inLobby = false
    for (const e of l) {
      if (e.path !== null && /^\/lobby(?:[/?#]|$)/.test(e.path)) { inLobby = true; continue }
      const b = e.branch
      if (b === null || e.path === null || !(e.path === `/b/${b}` || /^\/b\/[^/?#]+(?:[/?#]|$)/.test(e.path))) continue
      if (!visti.has(b)) {
        visti.add(b)
        if (inLobby && b in lobby) lobby[b]++
      }
    }
  }

  const out: EstrattoRamo[] = []
  const storie: Record<string, StoriaRamo> = {}
  for (const r of rami) {
    const id = String(r.id)
    const base = costruisciRamo(id, Number(r.current_generation), ultime.get(id) ?? null, perRamo.get(id) ?? [], demo, segmenti)
    out.push({ ...base, documenti: await documentiRamo(db, id, da, a) })
    storie[id] = await storiaRamo(db, id, { da, a, segmenti })
  }
  return { da, a, rami: out, lobby, segmentiFork: [...segmenti], storie }
}

export type Riepilogo = {
  da: number
  a: number
  rami: { id: string; sessioni: number; utenti: number; sopraSoglia: boolean }[]
  lobby: Record<string, number>
  /** Caratteristiche su cui si può forkare; vuoto = fork spento. */
  segmentiFork: Caratteristica[]
}

/**
 * Scrive `<dir>/riepilogo.json` ({ da, a, rami, lobby }) e `<dir>/estratto-<id>.json` (la finestra)
 * e `<dir>/storia-<id>.json` (tutta la vita del ramo), e restituisce il riepilogo. Quelli già
 * presenti vengono tolti: un'estrazione ripetuta non lascia i file dei rami nel frattempo archiviati.
 */
export function scriviEstratto(dir: string, estratto: Estratto): Riepilogo {
  fs.mkdirSync(dir, { recursive: true })
  for (const f of fs.readdirSync(dir)) if (/^(estratto|storia)-.*\.json$/.test(f)) fs.rmSync(path.join(dir, f))
  const riepilogo: Riepilogo = {
    da: estratto.da, a: estratto.a,
    rami: estratto.rami.map((r) => ({ id: r.id, sessioni: r.sessioni, utenti: r.utenti, sopraSoglia: r.sopraSoglia })),
    lobby: estratto.lobby,
    segmentiFork: estratto.segmentiFork,
  }
  fs.writeFileSync(path.join(dir, 'riepilogo.json'), JSON.stringify(riepilogo, null, 2))
  for (const r of estratto.rami) {
    fs.writeFileSync(path.join(dir, `estratto-${r.id}.json`), JSON.stringify(r, null, 2))
    fs.writeFileSync(path.join(dir, `storia-${r.id}.json`), JSON.stringify(estratto.storie[r.id], null, 1))
  }
  return riepilogo
}
