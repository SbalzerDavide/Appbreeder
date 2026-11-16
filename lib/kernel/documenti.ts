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

export type Limiti = { maxDocumenti?: number; maxByte?: number; maxCollezioni?: number }
const MAX_DOCUMENTI = 10_000
const MAX_BYTE = 16_384
const MAX_COLLEZIONI = 100
// aggiorna è un compare-and-swap su `dati`: in caso di scrittura concorrente rilegge e riprova.
const MAX_TENTATIVI_AGGIORNA = 20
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

// Condizione SQL di spazio per l'inserimento di un documento NUOVO: la collezione ha
// meno di maxDocumenti documenti e, se la collezione è nuova, il ramo ha meno di
// maxCollezioni collezioni distinte. Valutata nello stesso statement dell'INSERT, quindi
// il limite non viene superato neanche con scritture concorrenti.
// Argomenti: ramo, collezione, maxDocumenti, ramo, collezione, ramo, maxCollezioni.
const SPAZIO_LIBERO = `(SELECT COUNT(*) FROM documenti WHERE ramo = ? AND collezione = ?) < ?
  AND (EXISTS (SELECT 1 FROM documenti WHERE ramo = ? AND collezione = ?)
       OR (SELECT COUNT(DISTINCT collezione) FROM documenti WHERE ramo = ?) < ?)`

function argsSpazio(ramo: string, collezione: string, limiti?: Limiti): (string | number)[] {
  return [ramo, collezione, limiti?.maxDocumenti ?? MAX_DOCUMENTI,
    ramo, collezione, ramo, limiti?.maxCollezioni ?? MAX_COLLEZIONI]
}

export async function creaDocumento(db: Client, p: {
  ramo: string; collezione: string; userId: string; dati: Record<string, unknown>; id?: string; limiti?: Limiti
}): Promise<Documento> {
  valida(RE_COLLEZIONE, p.collezione, 'collezione')
  const id = p.id ?? newId()
  valida(RE_ID, id, 'id')
  const json = serializza(p.dati, p.limiti)
  let r
  try {
    r = await db.execute({
      sql: `INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a)
            SELECT ?, ?, ?, ?, ?, ${CREATO_A} WHERE ${SPAZIO_LIBERO}`,
      args: [p.ramo, p.collezione, id, json, p.userId, Date.now(), p.ramo, p.collezione,
        ...argsSpazio(p.ramo, p.collezione, p.limiti)],
    })
  } catch (e) {
    if (/UNIQUE|PRIMARY KEY|constraint/i.test(String((e as Error).message))) throw new ErroreDocumenti('esiste')
    throw e
  }
  if (r.rowsAffected === 0) throw new ErroreDocumenti('pieno')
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

const pausa = (ms: number) => new Promise<void>(res => setTimeout(res, ms))

// Merge superficiale (l'ultima scrittura vince campo per campo) senza perdere scritture
// concorrenti: compare-and-swap sul testo di `dati` letto, con nuovo tentativo se nel
// frattempo qualcun altro ha scritto. Niente json_patch (merge profondo, null cancella)
// e niente transazioni interattive (SQLITE_BUSY sul client a file).
export async function aggiornaDocumento(db: Client, p: {
  ramo: string; collezione: string; id: string; userId: string; campi: Record<string, unknown>; limiti?: Limiti
}): Promise<Documento> {
  valida(RE_COLLEZIONE, p.collezione, 'collezione')
  valida(RE_ID, p.id, 'id')
  serializza(p.campi, p.limiti)
  for (let tentativo = 0; tentativo < MAX_TENTATIVI_AGGIORNA; tentativo++) {
    const r = await leggiRiga(db, p)
    if (!r) throw new ErroreDocumenti('non_trovato')
    const letto = String(r.dati)
    const unito = serializza({ ...JSON.parse(letto), ...p.campi }, p.limiti)
    const u = await db.execute({
      sql: `UPDATE documenti SET dati = ?, modificato_da_utente = ?, modificato_a = ?
            WHERE ramo = ? AND collezione = ? AND id = ? AND dati = ?`,
      args: [unito, p.userId, Date.now(), p.ramo, p.collezione, p.id, letto],
    })
    if (u.rowsAffected > 0) return (await leggiDocumento(db, p))!
    await pausa(Math.random() * Math.min(2 ** tentativo, 20))
  }
  throw new Error(
    `aggiornaDocumento: ${MAX_TENTATIVI_AGGIORNA} tentativi falliti per scritture concorrenti su ` +
    `${p.ramo}/${p.collezione}/${p.id}`,
  )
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
  const ora = Date.now()
  const iniziale = serializza({ [p.campo]: p.delta }, p.limiti)
  const percorso = `'$.' || ?`
  const nuovo = `json_set(dati, ${percorso}, coalesce(json_extract(dati, ${percorso}), 0) + ?)`
  // Un solo statement, atomico. L'INSERT parte solo se il documento esiste già (→ conflitto
  // → DO UPDATE) o se c'è spazio per uno nuovo; il DO UPDATE si applica solo se il campo
  // è numerico (o assente/null) e se il risultato resta nel limite di byte.
  const r = await db.execute({
    sql: `INSERT INTO documenti (ramo, collezione, id, dati, autore_utente, creato_a)
          SELECT ?, ?, ?, ?, ?, ${CREATO_A}
          WHERE EXISTS (SELECT 1 FROM documenti WHERE ramo = ? AND collezione = ? AND id = ?)
             OR (${SPAZIO_LIBERO})
          ON CONFLICT(ramo, collezione, id) DO UPDATE SET
            dati = ${nuovo},
            modificato_da_utente = ?, modificato_a = ?
          WHERE coalesce(json_type(dati, ${percorso}), 'null') IN ('integer', 'real', 'null')
            AND length(CAST(${nuovo} AS BLOB)) <= ?`,
    args: [p.ramo, p.collezione, p.id, iniziale, p.userId,
      ora, p.ramo, p.collezione,
      p.ramo, p.collezione, p.id,
      ...argsSpazio(p.ramo, p.collezione, p.limiti),
      p.campo, p.campo, p.delta, p.userId, ora,
      p.campo,
      p.campo, p.campo, p.delta, p.limiti?.maxByte ?? MAX_BYTE],
  })
  if (r.rowsAffected === 0) {
    // Nessuna riga toccata: si distingue la causa rileggendo (solo per il codice d'errore).
    const riga = await leggiRiga(db, p)
    if (!riga) throw new ErroreDocumenti('pieno')
    const valore = (JSON.parse(String(riga.dati)) as Record<string, unknown>)[p.campo]
    if (valore !== undefined && valore !== null && typeof valore !== 'number') {
      throw new ErroreDocumenti('non_valido', `il campo ${p.campo} non è un numero`)
    }
    throw new ErroreDocumenti('troppo_grande')
  }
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
