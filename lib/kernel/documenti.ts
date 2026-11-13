import type { Client } from '@libsql/client'
import { newId } from './ids'
import { autoreOpaco } from './autore'

export type Documento = {
  id: string
  dati: Record<string, unknown>
  autore: string
  mio: boolean
  creato_a: number
  modificato_da: string | null
  modificato_a: number | null
}

type Codice = 'non_valido' | 'esiste' | 'non_trovato' | 'troppo_grande' | 'pieno'

export class ErroreDocumenti extends Error {
  constructor(public codice: Codice, messaggio?: string) {
    super(messaggio ?? codice)
    this.name = 'ErroreDocumenti'
  }
}

export type Limiti = { maxDocumenti?: number; maxByte?: number }
const MAX_DOCUMENTI = 10_000
const MAX_BYTE = 16_384
const LIMITE_DEFAULT = 100
const LIMITE_MAX = 500

const RE_COLLEZIONE = /^[a-z0-9_-]{1,40}$/
const RE_ID = /^[A-Za-z0-9_-]{1,64}$/
const RE_CAMPO = /^[A-Za-z0-9_]{1,40}$/

type Chiave = { ramo: string; collezione: string; id: string }

function valida(re: RegExp, v: unknown, nome: string): void {
  if (typeof v !== 'string' || !re.test(v)) throw new ErroreDocumenti('non_valido', `${nome} non valido`)
}

function serializza(dati: unknown, limiti?: Limiti): string {
  if (typeof dati !== 'object' || dati === null || Array.isArray(dati)) {
    throw new ErroreDocumenti('non_valido', 'dati deve essere un oggetto')
  }
  const json = JSON.stringify(dati)
  if (new TextEncoder().encode(json).length > (limiti?.maxByte ?? MAX_BYTE)) {
    throw new ErroreDocumenti('troppo_grande')
  }
  return json
}

type Riga = {
  id: unknown; dati: unknown; autore_utente: unknown; creato_a: unknown
  modificato_da_utente: unknown; modificato_a: unknown
}

async function inDocumento(r: Riga, mioAutore: string): Promise<Documento> {
  const autore = await autoreOpaco(String(r.autore_utente))
  return {
    id: String(r.id),
    dati: JSON.parse(String(r.dati)) as Record<string, unknown>,
    autore,
    mio: autore === mioAutore,
    creato_a: Number(r.creato_a),
    modificato_da: r.modificato_da_utente == null ? null : await autoreOpaco(String(r.modificato_da_utente)),
    modificato_a: r.modificato_a == null ? null : Number(r.modificato_a),
  }
}

// creato_a strettamente crescente per (ramo, collezione): serve al cursore `dopo`.
// Argomenti: Date.now(), ramo, collezione.
const CREATO_A = `max(?, coalesce((SELECT MAX(creato_a) FROM documenti WHERE ramo = ? AND collezione = ?), 0) + 1)`

const COLONNE = 'id, dati, autore_utente, creato_a, modificato_da_utente, modificato_a'

async function leggiRiga(db: Client, k: Chiave): Promise<Riga | null> {
  const r = await db.execute({
    sql: `SELECT ${COLONNE} FROM documenti WHERE ramo = ? AND collezione = ? AND id = ?`,
    args: [k.ramo, k.collezione, k.id],
  })
  return (r.rows[0] as unknown as Riga) ?? null
}

async function assicuraSpazio(db: Client, ramo: string, collezione: string, limiti?: Limiti): Promise<void> {
  const r = await db.execute({
    sql: 'SELECT COUNT(*) AS n FROM documenti WHERE ramo = ? AND collezione = ?',
    args: [ramo, collezione],
  })
  if (Number(r.rows[0].n) >= (limiti?.maxDocumenti ?? MAX_DOCUMENTI)) throw new ErroreDocumenti('pieno')
}

export async function creaDocumento(db: Client, p: {
  ramo: string; collezione: string; userId: string; dati: Record<string, unknown>; id?: string; limiti?: Limiti
}): Promise<Documento> {
  valida(RE_COLLEZIONE, p.collezione, 'collezione')
  const id = p.id ?? newId()
  valida(RE_ID, id, 'id')
  const json = serializza(p.dati, p.limiti)
  await assicuraSpazio(db, p.ramo, p.collezione, p.limiti)
  try {
    await db.execute({
      sql: `INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a) VALUES (?, ?, ?, ?, ?, ${CREATO_A})`,
      args: [p.ramo, p.collezione, id, json, p.userId, Date.now(), p.ramo, p.collezione],
    })
  } catch (e) {
    if (/UNIQUE|PRIMARY KEY|constraint/i.test(String((e as Error).message))) throw new ErroreDocumenti('esiste')
    throw e
  }
  return (await leggiDocumento(db, { ramo: p.ramo, collezione: p.collezione, id, userId: p.userId }))!
}

export async function leggiDocumento(db: Client, p: {
  ramo: string; collezione: string; id: string; userId: string
}): Promise<Documento | null> {
  valida(RE_COLLEZIONE, p.collezione, 'collezione')
  valida(RE_ID, p.id, 'id')
  const r = await leggiRiga(db, p)
  return r ? inDocumento(r, await autoreOpaco(p.userId)) : null
}

export async function aggiornaDocumento(db: Client, p: {
  ramo: string; collezione: string; id: string; userId: string; campi: Record<string, unknown>; limiti?: Limiti
}): Promise<Documento> {
  valida(RE_COLLEZIONE, p.collezione, 'collezione')
  valida(RE_ID, p.id, 'id')
  serializza(p.campi, p.limiti)
  const r = await leggiRiga(db, p)
  if (!r) throw new ErroreDocumenti('non_trovato')
  const unito = serializza({ ...JSON.parse(String(r.dati)), ...p.campi }, p.limiti)
  await db.execute({
    sql: `UPDATE documenti SET dati = ?, modificato_da_utente = ?, modificato_a = ?
          WHERE ramo = ? AND collezione = ? AND id = ?`,
    args: [unito, p.userId, Date.now(), p.ramo, p.collezione, p.id],
  })
  return (await leggiDocumento(db, p))!
}

export async function incrementaCampo(db: Client, p: {
  ramo: string; collezione: string; id: string; userId: string; campo: string; delta: number; limiti?: Limiti
}): Promise<Documento> {
  valida(RE_COLLEZIONE, p.collezione, 'collezione')
  valida(RE_ID, p.id, 'id')
  valida(RE_CAMPO, p.campo, 'campo')
  if (typeof p.delta !== 'number' || !Number.isFinite(p.delta)) {
    throw new ErroreDocumenti('non_valido', 'delta non valido')
  }
  if (!(await leggiRiga(db, p))) await assicuraSpazio(db, p.ramo, p.collezione, p.limiti)
  const ora = Date.now()
  const iniziale = serializza({ [p.campo]: p.delta }, p.limiti)
  const nuovo = `json_set(dati, '$.' || ?, coalesce(json_extract(dati, '$.' || ?), 0) + ?)`
  // Un solo statement: il DO UPDATE si applica solo se il risultato resta nel limite.
  const r = await db.execute({
    sql: `INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a)
          VALUES (?, ?, ?, ?, ?, ${CREATO_A})
          ON CONFLICT(ramo, collezione, id) DO UPDATE SET
            dati = ${nuovo},
            modificato_da_utente = ?, modificato_a = ?
          WHERE length(CAST(${nuovo} AS BLOB)) <= ?`,
    args: [p.ramo, p.collezione, p.id, iniziale, p.userId,
      ora, p.ramo, p.collezione,
      p.campo, p.campo, p.delta, p.userId, ora,
      p.campo, p.campo, p.delta, p.limiti?.maxByte ?? MAX_BYTE],
  })
  if (r.rowsAffected === 0) throw new ErroreDocumenti('troppo_grande')
  return (await leggiDocumento(db, p))!
}

export async function elencaDocumenti(db: Client, p: {
  ramo: string; collezione: string; userId: string
  limite?: number; ordine?: 'creato_a' | '-creato_a'; dopo?: number
}): Promise<Documento[]> {
  valida(RE_COLLEZIONE, p.collezione, 'collezione')
  const limite = Math.min(Math.max(Math.trunc(p.limite ?? LIMITE_DEFAULT) || LIMITE_DEFAULT, 1), LIMITE_MAX)
  const desc = p.ordine === '-creato_a'
  const args: (string | number)[] = [p.ramo, p.collezione]
  let filtro = ''
  if (p.dopo !== undefined) {
    filtro = desc ? ' AND creato_a < ?' : ' AND creato_a > ?'
    args.push(p.dopo)
  }
  args.push(limite)
  const r = await db.execute({
    sql: `SELECT ${COLONNE} FROM documenti WHERE ramo = ? AND collezione = ?${filtro}
          ORDER BY creato_a ${desc ? 'DESC' : 'ASC'}, id ${desc ? 'DESC' : 'ASC'} LIMIT ?`,
    args,
  })
  const mio = await autoreOpaco(p.userId)
  return Promise.all(r.rows.map(row => inDocumento(row as unknown as Riga, mio)))
}

export async function copiaDocumenti(db: Client, padre: string, figlio: string): Promise<number> {
  const r = await db.execute({
    sql: `INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a, modificato_da_utente, modificato_a)
          SELECT ?, collezione, id, dati, autore_utente, creato_a, modificato_da_utente, modificato_a
          FROM documenti WHERE ramo = ?`,
    args: [figlio, padre],
  })
  return r.rowsAffected
}
