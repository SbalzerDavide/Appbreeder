import type { Client } from '@libsql/client'
import { getBranch } from './branches'
import {
  ErroreDocumenti, creaDocumento, leggiDocumento, aggiornaDocumento,
  incrementaCampo, elencaDocumenti, type Limiti,
} from './documenti'
import { creaLimitatoreScritture, type LimitatoreScritture } from './limite-scritture'

export type RichiestaRamo = {
  metodo: 'GET' | 'POST' | 'PATCH'
  ramo: string
  collezione: string
  doc?: string
  azione?: 'incrementa'
  corpo?: unknown
  query?: URLSearchParams
  userId: string | null
}
export type RispostaRamo = { stato: number; corpo: unknown }
export type OpzioniApiRamo = { limitatore?: LimitatoreScritture; limiti?: Limiti }

// Unico per processo: le route condividono lo stesso conteggio di scritture.
const limitatoreDefault = creaLimitatoreScritture()

const err = (stato: number, errore: string): RispostaRamo => ({ stato, corpo: { errore } })

const STATO: Record<string, number> = {
  non_valido: 400, troppo_grande: 400, esiste: 409, non_trovato: 404, pieno: 413,
}

function oggetto(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

export async function gestisciApiRamo(db: Client, r: RichiestaRamo, o: OpzioniApiRamo = {}): Promise<RispostaRamo> {
  if (r.metodo !== 'GET' && r.metodo !== 'POST' && r.metodo !== 'PATCH') {
    return err(405, 'metodo_non_consentito')
  }
  if (r.userId === null) return err(401, 'non_autenticato')
  // Ogni POST/PATCH consuma un gettone, prima di toccare il database.
  if (r.metodo !== 'GET' && !(o.limitatore ?? limitatoreDefault).consenti(`${r.userId}\u0000${r.ramo}`)) {
    return err(429, 'troppe_richieste')
  }
  const ramo = await getBranch(db, r.ramo)
  if (!ramo || ramo.status !== 'alive') return err(404, 'non_trovato')

  const userId = r.userId
  const k = { ramo: r.ramo, collezione: r.collezione, userId, limiti: o.limiti }
  const corpo = oggetto(r.corpo)
  try {
    if (r.doc === undefined) {
      if (r.metodo === 'GET') {
        const q = r.query ?? new URLSearchParams()
        const p: { limite?: number; ordine?: 'creato_a' | '-creato_a'; dopo?: number } = {}
        const limite = q.get('limite')
        if (limite !== null) {
          p.limite = Number(limite)
          if (limite.trim() === '' || !Number.isFinite(p.limite)) return err(400, 'non_valido')
        }
        const dopo = q.get('dopo')
        if (dopo !== null) {
          p.dopo = Number(dopo)
          if (dopo.trim() === '' || !Number.isFinite(p.dopo)) return err(400, 'non_valido')
        }
        const ordine = q.get('ordine')
        if (ordine !== null) {
          if (ordine !== 'creato_a' && ordine !== '-creato_a') return err(400, 'non_valido')
          p.ordine = ordine
        }
        return { stato: 200, corpo: { documenti: await elencaDocumenti(db, { ...k, ...p }) } }
      }
      if (r.metodo === 'POST') {
        const dati = oggetto(corpo?.dati)
        if (!dati) return err(400, 'non_valido')
        const id = corpo?.id
        if (id !== undefined && typeof id !== 'string') return err(400, 'non_valido')
        return { stato: 201, corpo: { documento: await creaDocumento(db, { ...k, dati, id }) } }
      }
      return err(405, 'metodo_non_consentito')
    }

    if (r.azione === 'incrementa') {
      if (r.metodo !== 'POST') return err(405, 'metodo_non_consentito')
      if (!corpo || typeof corpo.campo !== 'string' || typeof corpo.delta !== 'number') return err(400, 'non_valido')
      return { stato: 200, corpo: { documento: await incrementaCampo(db, { ...k, id: r.doc, campo: corpo.campo, delta: corpo.delta }) } }
    }
    if (r.metodo === 'GET') {
      const d = await leggiDocumento(db, { ...k, id: r.doc })
      return d ? { stato: 200, corpo: { documento: d } } : err(404, 'non_trovato')
    }
    if (r.metodo === 'PATCH') {
      const campi = oggetto(corpo?.campi)
      if (!campi) return err(400, 'non_valido')
      return { stato: 200, corpo: { documento: await aggiornaDocumento(db, { ...k, id: r.doc, campi }) } }
    }
    return err(405, 'metodo_non_consentito')
  } catch (e) {
    if (e instanceof ErroreDocumenti) return err(STATO[e.codice] ?? 400, e.codice)
    throw e
  }
}
