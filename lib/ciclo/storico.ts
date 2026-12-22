import fs from 'node:fs'
import path from 'node:path'
import type { Client } from '@libsql/client'
import { caricaLibrerie } from '@/lib/kernel/semi/librerie'
import { dirLineage, idValido } from '@/lib/kernel/semi/percorsi'
import { validaSeme, type Dichiarazione } from '@/lib/kernel/semi/validatore'
import { segmentiFork, type Caratteristica } from './segmenti'
import { SONDA } from './sonda'

/**
 * Storico di ogni ramo (spec `2026-12-21-storico-dei-rami-design.md`): le notti con i loro numeri
 * ed esiti, e le generazioni con tipo, leve cambiate, righe e uso. Si ricostruisce da capo da
 * lineage, DB e telemetria: nessuna dipendenza da ciò che è stato scritto le notti prima.
 */

const SOGLIA_SESSIONI = 3
const SOGLIA_UTENTI = 2
const MAX_MOTIVO = 240

export type Gruppi = Partial<Record<Caratteristica, Record<string, number>>>

export type Uso = { sessioni: number; persone: number; gruppi: Gruppi; eventi: Record<string, number> }

export type TipoGenerazione = 'genesi' | 'nascita da fork' | 'nessuna modifica' | 'correzione' | 'amplificazione' | 'modifica'

export type Generazione = {
  numero: number
  quando: string | null
  giorno: number | null
  modello: string | null
  tipo: TipoGenerazione
  leve: { nome: string; prima: unknown; dopo: unknown }[]
  librerie: { aggiunte: string[]; tolte: string[] }
  righe: { aggiunte: number; tolte: number }
  motivo: string | null
  uso: Uso
}

export type Esito =
  | { tipo: 'sotto soglia' }
  | { tipo: 'nessun esito' }
  | { tipo: 'generazione'; quando: string; generazione: number; tipoGenerazione: TipoGenerazione; motivo: string | null }
  | { tipo: 'scartata'; quando: string; generazione: number | null; motivo: string | null }
  | { tipo: 'guasto'; quando: string; motivo: string | null }
  | { tipo: 'fork'; quando: string; figlio: string; segmento: string | null }
  | { tipo: 'fork annullato'; quando: string; segmento: string | null; motivo: string | null }
  | { tipo: 'archiviato'; quando: string; motivo: string | null }

export type Notte = {
  da: number
  a: number
  giorno: number | null
  sessioni: number
  persone: number
  sopraSoglia: boolean
  gruppi: Gruppi
  esiti: Esito[]
}

export type StoricoRamo = {
  ramo: string
  padre: string | null
  stato: string
  generazione: number
  segmentiFork: Caratteristica[]
  riepilogo: {
    notti: number
    sopraSoglia: number
    generazioni: Partial<Record<TipoGenerazione, number>>
    scartate: number
    guasti: number
    fork: number
    forkAnnullati: number
  }
  notti: Notte[]
  generazioni: Generazione[]
}

// --- lettura della lineage ---------------------------------------------------------------------

function leggi(p: string): string | null {
  try { return fs.readFileSync(p, 'utf8') } catch { return null }
}

function campo(testo: string, nome: string): string | null {
  const m = new RegExp(`^(?:- )?${nome}:[ \\t]*(.+)$`, 'm').exec(testo)
  return m ? m[1].trim() : null
}

function quando(testo: string): string | null {
  const q = campo(testo, 'quando')
  return q !== null && Number.isFinite(Date.parse(q)) ? q : null
}

function giorno(testo: string): number | null {
  const g = campo(testo, 'giorno')
  return g !== null && /^\d+$/.test(g) ? Number(g) : null
}

/** Testo della sezione `## <titolo>` fino al titolo successivo. */
function sezione(testo: string, titolo: string): string | null {
  const righe = testo.split('\n')
  const i = righe.findIndex((r) => r.trim().toLowerCase() === `## ${titolo}`.toLowerCase())
  if (i < 0) return null
  const fine = righe.findIndex((r, j) => j > i && /^##? /.test(r))
  return righe.slice(i + 1, fine < 0 ? undefined : fine).join('\n').trim() || null
}

/** La prima frase di un testo, su una riga, al massimo `MAX_MOTIVO` caratteri. */
function primaFrase(testo: string | null): string | null {
  if (!testo) return null
  const riga = testo.replace(/\s+/g, ' ').trim()
  // «Priorità (b).» da sola non dice nulla: diventa «Priorità (b): <frase successiva>». Con (b) o (c)
  // le frasi «Per (a): …» spiegano perché non è una correzione, non il motivo: si saltano.
  const p = /^(priorità \(([abc])\))\.\s+(\S.*)$/i.exec(riga)
  if (p) {
    let resto = p[3]
    if (p[2].toLowerCase() !== 'a') {
      for (let m; (m = /^per \(a\)[^.!?]*[.!?]\s+(\S.*)$/i.exec(resto)); ) resto = m[1]
    }
    return primaFrase(`${p[1]}: ${resto}`)
  }
  const m = /^(.+?[.!?])(?:\s|$)/.exec(riga)
  const frase = m ? m[1] : riga
  return frase.length > MAX_MOTIVO ? `${frase.slice(0, MAX_MOTIVO - 1)}…` : frase
}

function elencoNote(dir: string): string[] {
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort().map((f) => path.join(dir, f))
  } catch {
    return []
  }
}

function numeriGenerazioni(id: string): number[] {
  let nomi: string[]
  try { nomi = fs.readdirSync(path.join(dirLineage(), id)) } catch { return [] }
  return nomi
    .map((n) => /^gen-(\d+)$/.exec(n))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => Number(m[1]))
    .filter((n) => fs.existsSync(path.join(dirLineage(), id, `gen-${n}`, 'index.html')))
    .sort((x, y) => x - y)
}

// --- confronto tra due pagine ------------------------------------------------------------------

function dichiarazione(html: string | null): Dichiarazione | null {
  if (html === null) return null
  try { return validaSeme(html, caricaLibrerie()).dichiarazione } catch { return null }
}

function confrontaLeve(prima: Dichiarazione | null, dopo: Dichiarazione | null): Generazione['leve'] {
  const vecchie = new Map((prima?.leve ?? []).map((l) => [l.nome, l.valore]))
  const nuove = new Map((dopo?.leve ?? []).map((l) => [l.nome, l.valore]))
  const out: Generazione['leve'] = []
  for (const [nome, valore] of nuove) {
    if (!vecchie.has(nome)) out.push({ nome, prima: null, dopo: valore })
    else if (JSON.stringify(vecchie.get(nome)) !== JSON.stringify(valore)) out.push({ nome, prima: vecchie.get(nome), dopo: valore })
  }
  for (const [nome, valore] of vecchie) if (!nuove.has(nome)) out.push({ nome, prima: valore, dopo: null })
  return out
}

function confrontaLibrerie(prima: Dichiarazione | null, dopo: Dichiarazione | null): Generazione['librerie'] {
  const v = new Set(prima?.librerie ?? [])
  const n = new Set(dopo?.librerie ?? [])
  return { aggiunte: [...n].filter((u) => !v.has(u)), tolte: [...v].filter((u) => !n.has(u)) }
}

/** Righe aggiunte e tolte, confrontando le pagine come insiemi di righe (con ripetizioni). */
function confrontaRighe(prima: string | null, dopo: string): Generazione['righe'] {
  if (prima === null) return { aggiunte: 0, tolte: 0 }
  const conta = (t: string) => {
    const m = new Map<string, number>()
    for (const r of t.split('\n')) m.set(r, (m.get(r) ?? 0) + 1)
    return m
  }
  const v = conta(prima), n = conta(dopo)
  let aggiunte = 0, tolte = 0
  for (const [r, k] of n) aggiunte += Math.max(0, k - (v.get(r) ?? 0))
  for (const [r, k] of v) tolte += Math.max(0, k - (n.get(r) ?? 0))
  return { aggiunte, tolte }
}

function tipoDaPriorita(changelog: string): TipoGenerazione {
  const perche = sezione(changelog, 'Perché') ?? changelog
  const m = /priorit[àa]\s*\(?\s*([abc])\s*\)/i.exec(perche) ?? /priorit[àa]\s*\(?\s*([abc])\s*\)/i.exec(changelog)
  if (!m) return 'modifica'
  return m[1].toLowerCase() === 'a' ? 'correzione' : m[1].toLowerCase() === 'b' ? 'amplificazione' : 'modifica'
}

// --- telemetria --------------------------------------------------------------------------------

type Persona = Record<Caratteristica, string>
type Evento = { sessione: string; utente: string; tipo: string; generazione: number | null; quando: number }

function uso(eventi: Evento[], persone: Map<string, Persona>, segmenti: Caratteristica[]): Uso {
  const utenti = new Set(eventi.map((e) => e.utente))
  const gruppi: Gruppi = {}
  for (const c of segmenti) {
    const g: Record<string, number> = {}
    for (const u of [...utenti].sort()) {
      const v = persone.get(u)?.[c]
      if (v !== undefined) g[v] = (g[v] ?? 0) + 1
    }
    gruppi[c] = Object.fromEntries(Object.entries(g).sort(([x], [y]) => x.localeCompare(y)))
  }
  const tipi: Record<string, number> = {}
  for (const e of eventi) tipi[e.tipo] = (tipi[e.tipo] ?? 0) + 1
  return {
    sessioni: new Set(eventi.map((e) => e.sessione)).size,
    persone: utenti.size,
    gruppi,
    eventi: Object.fromEntries(Object.entries(tipi).sort(([x], [y]) => x.localeCompare(y))),
  }
}

// --- costruzione -------------------------------------------------------------------------------

type RigaRamo = { id: string; status: string; parent_id: string | null; born_generation: number; current_generation: number; created_at: number; archived_at: number | null }

async function costruisciRamo(
  db: Client, r: RigaRamo, finestre: { da: number; a: number }[], persone: Map<string, Persona>,
  segmenti: Caratteristica[], figli: RigaRamo[],
): Promise<StoricoRamo> {
  const dir = path.join(dirLineage(), r.id)
  const eventi: Evento[] = (await db.execute({
    sql: `SELECT e.session_id, e.user_id, e.type, e.generation, e.created_at FROM events e
          WHERE e.branch_id = ? AND e.user_id NOT IN (SELECT id FROM users WHERE nickname = ?)
          ORDER BY e.created_at`,
    args: [r.id, SONDA],
  })).rows.map((x) => ({
    sessione: String(x.session_id), utente: String(x.user_id), tipo: String(x.type),
    generazione: x.generation === null ? null : Number(x.generation), quando: Number(x.created_at),
  }))
  const modelli = new Map<number, string>()
  for (const g of (await db.execute({ sql: 'SELECT number, model FROM generations WHERE branch_id = ?', args: [r.id] })).rows) {
    modelli.set(Number(g.number), String(g.model))
  }

  // Generazioni.
  const numeri = numeriGenerazioni(r.id)
  const generazioni: Generazione[] = []
  let precedente: string | null = null
  numeri.forEach((n, i) => {
    const html = leggi(path.join(dir, `gen-${n}`, 'index.html')) ?? ''
    const changelog = leggi(path.join(dir, `gen-${n}`, 'changelog.md')) ?? ''
    let base = precedente
    let tipo: TipoGenerazione
    if (i === 0 && r.parent_id !== null) {
      base = leggi(path.join(dirLineage(), r.parent_id, `gen-${r.born_generation}`, 'index.html'))
      tipo = 'nascita da fork'
    } else if (i === 0) {
      tipo = 'genesi'
    } else {
      tipo = html === base ? 'nessuna modifica' : tipoDaPriorita(changelog)
    }
    const dPrima = dichiarazione(base), dDopo = dichiarazione(html)
    generazioni.push({
      numero: n,
      quando: quando(changelog),
      giorno: giorno(changelog),
      modello: modelli.get(n) ?? null,
      tipo,
      leve: base === null ? [] : confrontaLeve(dPrima, dDopo),
      librerie: base === null ? { aggiunte: [], tolte: [] } : confrontaLibrerie(dPrima, dDopo),
      righe: confrontaRighe(base, html),
      motivo: tipo === 'genesi' ? null : primaFrase(sezione(changelog, 'Perché')),
      uso: uso(eventi.filter((e) => e.generazione === n), persone, segmenti),
    })
    precedente = html
  })

  // Esiti: generazioni (esclusa la nascita), note della lineage, fork dei figli.
  type Voce = { ms: number; giorno: number | null; prima: boolean; esito: Esito }
  const voci: Voce[] = []
  for (const g of generazioni) {
    if (g.tipo === 'genesi' || g.tipo === 'nascita da fork' || g.quando === null) continue
    voci.push({ ms: Date.parse(g.quando), giorno: g.giorno, prima: false, esito: {
      tipo: 'generazione', quando: g.quando, generazione: g.numero, tipoGenerazione: g.tipo, motivo: g.motivo,
    } })
  }
  for (const f of elencoNote(path.join(dir, 'scartate'))) {
    const t = leggi(f) ?? '', q = quando(t)
    if (q === null) continue
    const n = /-gen-(\d+)(?:-\d+)?\.md$/.exec(f)
    voci.push({ ms: Date.parse(q), giorno: giorno(t), prima: false, esito: {
      tipo: 'scartata', quando: q, generazione: n ? Number(n[1]) : null, motivo: primaFrase(sezione(t, 'Motivo')),
    } })
  }
  for (const f of elencoNote(path.join(dir, 'notti'))) {
    const t = leggi(f) ?? '', q = quando(t)
    if (q === null) continue
    voci.push({ ms: Date.parse(q), giorno: giorno(t), prima: false, esito: {
      tipo: 'guasto', quando: q, motivo: primaFrase(campo(t, 'non valutata')),
    } })
  }
  for (const f of elencoNote(path.join(dir, 'fork-annullati'))) {
    const t = leggi(f) ?? '', q = quando(t)
    if (q === null) continue
    const segmento = campo(t, 'segmento')
    voci.push({ ms: Date.parse(q), giorno: giorno(t), prima: false, esito: {
      tipo: 'fork annullato', quando: q, segmento: segmento === 'non indicato' ? null : segmento,
      motivo: primaFrase(sezione(t, "Motivo dell'annullamento")),
    } })
  }
  for (const figlio of figli) {
    const t = leggi(path.join(dirLineage(), figlio.id, 'ORIGINE.md')) ?? ''
    const q = quando(t) ?? new Date(figlio.created_at).toISOString()
    const segmento = campo(t, 'segmento')
    voci.push({ ms: Date.parse(q), giorno: giorno(t), prima: false, esito: {
      tipo: 'fork', quando: q, figlio: figlio.id, segmento: segmento === 'non indicato' ? null : segmento,
    } })
  }
  const archiviato = leggi(path.join(dir, 'ARCHIVIATO.md'))
  if (archiviato !== null && quando(archiviato) !== null) {
    const q = quando(archiviato) as string
    voci.push({ ms: Date.parse(q), giorno: null, prima: true, esito: {
      tipo: 'archiviato', quando: q, motivo: primaFrase(sezione(archiviato, 'Motivo')),
    } })
  }
  voci.sort((x, y) => x.ms - y.ms)

  // Notti in cui il ramo esisteva ed era vivo.
  const proprie = finestre.filter((f) => r.created_at <= f.a && (r.archived_at === null || r.archived_at > f.da))
  const notti: Notte[] = proprie.map((f) => {
    const ev = eventi.filter((e) => e.quando > f.da && e.quando <= f.a)
    const u = uso(ev, persone, segmenti)
    return {
      da: f.da, a: f.a, giorno: null, sessioni: u.sessioni, persone: u.persone,
      sopraSoglia: u.sessioni >= SOGLIA_SESSIONI && u.persone >= SOGLIA_UTENTI, gruppi: u.gruppi, esiti: [],
    }
  })
  for (const v of voci) {
    // Gli esiti si scrivono dopo l'estrazione (notte con la `a` più grande ≤ momento);
    // l'archiviazione prima (notte con la `a` più piccola ≥ momento).
    const notte = v.prima
      ? notti.find((x) => x.a >= v.ms)
      : [...notti].reverse().find((x) => x.a <= v.ms)
    if (!notte) continue
    notte.esiti.push(v.esito)
    if (notte.giorno === null && v.giorno !== null) notte.giorno = v.giorno
  }
  for (const x of notti) if (x.esiti.length === 0) x.esiti.push({ tipo: x.sopraSoglia ? 'nessun esito' : 'sotto soglia' })

  const conta = (t: Esito['tipo']) => notti.reduce((s, x) => s + x.esiti.filter((e) => e.tipo === t).length, 0)
  const perTipo: Partial<Record<TipoGenerazione, number>> = {}
  for (const g of generazioni) perTipo[g.tipo] = (perTipo[g.tipo] ?? 0) + 1
  return {
    ramo: r.id, padre: r.parent_id, stato: r.status, generazione: r.current_generation, segmentiFork: [...segmenti],
    riepilogo: {
      notti: notti.length, sopraSoglia: notti.filter((x) => x.sopraSoglia).length, generazioni: perTipo,
      scartate: conta('scartata'), guasti: conta('guasto'), fork: conta('fork'), forkAnnullati: conta('fork annullato'),
    },
    notti, generazioni,
  }
}

/** Lo storico di ogni ramo con una cartella `lineage/<id>/`, in ordine di id. */
export async function costruisciStorico(
  db: Client, opz: { segmenti?: Caratteristica[] } = {},
): Promise<StoricoRamo[]> {
  const segmenti = opz.segmenti ?? segmentiFork()
  const rami: RigaRamo[] = (await db.execute(
    'SELECT id, status, parent_id, born_generation, current_generation, created_at, archived_at FROM branches ORDER BY id',
  )).rows.map((x) => ({
    id: String(x.id), status: String(x.status), parent_id: x.parent_id === null ? null : String(x.parent_id),
    born_generation: Number(x.born_generation), current_generation: Number(x.current_generation),
    created_at: Number(x.created_at), archived_at: x.archived_at === null ? null : Number(x.archived_at),
  }))
  const finestre = (await db.execute('SELECT da, a FROM cicli ORDER BY a, da')).rows
    .map((x) => ({ da: Number(x.da), a: Number(x.a) }))
  const persone = new Map<string, Persona>()
  for (const u of (await db.execute('SELECT id, sex, age_band, education, profession FROM users')).rows) {
    persone.set(String(u.id), {
      sex: String(u.sex), age_band: String(u.age_band), education: String(u.education), profession: String(u.profession),
    })
  }
  const out: StoricoRamo[] = []
  for (const r of rami) {
    if (!idValido(r.id) || !fs.existsSync(path.join(dirLineage(), r.id))) continue
    out.push(await costruisciRamo(db, r, finestre, persone, segmenti, rami.filter((x) => x.parent_id === r.id)))
  }
  return out
}

// --- markdown ----------------------------------------------------------------------------------

function valore(v: unknown): string {
  return v === null ? '—' : typeof v === 'string' ? `«${v}»` : JSON.stringify(v)
}

function gruppiInRiga(g: Gruppi): string {
  return Object.entries(g)
    .map(([c, vals]) => `${c}: ${Object.entries(vals ?? {}).map(([k, n]) => `${k} ${n}`).join(', ') || '—'}`)
    .join('; ')
}

function cella(t: string): string {
  return t.replace(/\|/g, '\\|').replace(/\n/g, ' ')
}

function esitoInRiga(e: Esito): string {
  switch (e.tipo) {
    case 'sotto soglia': return 'sotto soglia'
    case 'nessun esito': return 'sopra soglia, nessun esito (digest fallito o nessuna proposta)'
    case 'generazione': return `gen ${e.generazione}, ${e.tipoGenerazione}${e.motivo ? `: ${e.motivo}` : ''}`
    case 'scartata': return `scartata${e.generazione !== null ? ` (gen ${e.generazione})` : ''}${e.motivo ? `: ${e.motivo}` : ''}`
    case 'guasto': return `guasto${e.motivo ? `: ${e.motivo}` : ''}`
    case 'fork': return `fork in ${e.figlio}${e.segmento ? ` (${e.segmento})` : ''}`
    case 'fork annullato': return `fork annullato${e.segmento ? ` (${e.segmento})` : ''}${e.motivo ? `: ${e.motivo}` : ''}`
    case 'archiviato': return `archiviato${e.motivo ? `: ${e.motivo}` : ''}`
  }
}

export function storicoMarkdown(s: StoricoRamo): string {
  const r = s.riepilogo
  const perTipo = Object.entries(r.generazioni).map(([t, n]) => `${t} ${n}`).join(', ') || 'nessuna'
  const righe: string[] = [
    `# Storico di ${s.ramo}`,
    '',
    'Generato dal ciclo a fine notte da lineage, DB e telemetria (`npm run ciclo:storico`): non modificarlo a mano.',
    '',
    `- stato: ${s.stato}, generazione attuale ${s.generazione}`,
    `- padre: ${s.padre ?? 'nessuno'}`,
    `- caratteristiche per i gruppi e il fork: ${s.segmentiFork.join(', ') || 'nessuna (fork spento)'}`,
    `- notti: ${r.notti}, sopra soglia ${r.sopraSoglia}`,
    `- generazioni: ${perTipo}`,
    `- scartate ${r.scartate}, guasti ${r.guasti}, fork ${r.fork}, fork annullati ${r.forkAnnullati}`,
    '',
    '## Notti',
    '',
    '| Fine notte (UTC) | Giorno | Sessioni | Persone | Gruppi | Esito |',
    '|---|---|---|---|---|---|',
    ...s.notti.map((n) => `| ${new Date(n.a).toISOString().slice(0, 16).replace('T', ' ')} | ${n.giorno ?? ''} | ${n.sessioni} | ${n.persone} | ${cella(gruppiInRiga(n.gruppi))} | ${cella(n.esiti.map(esitoInRiga).join(' · '))} |`),
    '',
    '## Generazioni',
    '',
  ]
  for (const g of s.generazioni) {
    righe.push(`### gen ${g.numero} · ${g.tipo}`, '')
    righe.push(`- quando: ${g.quando ?? 'non indicato'}${g.giorno !== null ? `, giorno ${g.giorno}` : ''}${g.modello ? `, modello ${g.modello}` : ''}`)
    if (g.motivo) righe.push(`- perché: ${g.motivo}`)
    if (g.leve.length > 0) righe.push(`- leve: ${g.leve.map((l) => `${l.nome} ${valore(l.prima)} → ${valore(l.dopo)}`).join('; ')}`)
    if (g.librerie.aggiunte.length > 0) righe.push(`- librerie aggiunte: ${g.librerie.aggiunte.join(', ')}`)
    if (g.librerie.tolte.length > 0) righe.push(`- librerie tolte: ${g.librerie.tolte.join(', ')}`)
    if (g.tipo !== 'genesi') righe.push(`- righe: +${g.righe.aggiunte} −${g.righe.tolte}`)
    const eventi = Object.entries(g.uso.eventi).map(([t, n]) => `${t} ${n}`).join(', ')
    righe.push(`- uso: ${g.uso.sessioni} sessioni, ${g.uso.persone} persone${eventi ? ` (${eventi})` : ''}`)
    const gr = gruppiInRiga(g.uso.gruppi)
    if (gr) righe.push(`- gruppi: ${gr}`)
    righe.push('')
  }
  return righe.join('\n')
}

/**
 * Scrive `lineage/<id>/STORICO.md` e `lineage/<id>/storico.json` per ogni ramo che ha una lineage,
 * e aggiorna `generations.metrics_json` con l'uso di ogni generazione. Idempotente.
 */
export async function scriviStorico(
  db: Client, opz: { segmenti?: Caratteristica[] } = {},
): Promise<{ rami: string[] }> {
  const storici = await costruisciStorico(db, opz)
  for (const s of storici) {
    const dir = path.join(dirLineage(), s.ramo)
    fs.writeFileSync(path.join(dir, 'storico.json'), JSON.stringify(s, null, 2) + '\n')
    fs.writeFileSync(path.join(dir, 'STORICO.md'), storicoMarkdown(s))
    for (const g of s.generazioni) {
      await db.execute({
        sql: 'UPDATE generations SET metrics_json = ? WHERE branch_id = ? AND number = ?',
        args: [JSON.stringify(g.uso), s.ramo, g.numero],
      })
    }
  }
  return { rami: storici.map((s) => s.ramo) }
}
