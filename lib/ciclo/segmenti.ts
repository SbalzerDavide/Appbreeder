/**
 * Le caratteristiche demografiche su cui il ciclo può forkare un ramo (spec
 * `2026-12-21-segmenti-del-fork-design.md`). Si scelgono con `CICLO_SEGMENTI_FORK`:
 * non impostata o vuota = tutte; `nessuno` = fork spento; altrimenti un elenco separato da virgole.
 * Valgono in due punti: l'estratto mostra all'agente solo queste (`demografia`, `segmentiFork`) e
 * `forka` rifiuta un segmento che ne nomina altre. Con un esperimento attivo (`ESPERIMENTO`) il
 * valore sta in `esperimento.json` (`segmentiFork`, stessa sintassi) e la variabile va lasciata vuota.
 */

import { esperimentoAttivo } from '../kernel/esperimento'

export const CARATTERISTICHE = ['sex', 'age_band', 'education', 'profession'] as const
export type Caratteristica = (typeof CARATTERISTICHE)[number]

const NESSUNO = 'nessuno'

function eCaratteristica(x: string): x is Caratteristica {
  return (CARATTERISTICHE as readonly string[]).includes(x)
}

/** Caratteristiche attive, nell'ordine di `CARATTERISTICHE`. Lancia su un nome sconosciuto. */
export function segmentiFork(env: Record<string, string | undefined> = process.env): Caratteristica[] {
  const e = esperimentoAttivo(env)
  if (e) return segmentiDaValore(e.config.segmentiFork, `${e.radice}/esperimento.json (segmentiFork)`)
  return segmentiDaValore(env.CICLO_SEGMENTI_FORK ?? '', 'CICLO_SEGMENTI_FORK')
}

/** Interpreta un valore nella sintassi di CICLO_SEGMENTI_FORK; `origine` compare negli errori. */
export function segmentiDaValore(valore: string, origine = 'CICLO_SEGMENTI_FORK'): Caratteristica[] {
  const grezzo = valore.trim().toLowerCase()
  if (grezzo === '') return [...CARATTERISTICHE]
  const nomi = grezzo.split(',').map((x) => x.trim()).filter(Boolean)
  if (nomi.includes(NESSUNO)) {
    if (nomi.length > 1) {
      throw new Error(`${origine}: «${NESSUNO}» non si combina con altre caratteristiche (valore: ${grezzo}).`)
    }
    return []
  }
  const sconosciuti = nomi.filter((x) => !eCaratteristica(x))
  if (sconosciuti.length > 0) {
    throw new Error(
      `${origine}: caratteristica sconosciuta ${sconosciuti.map((x) => `«${x}»`).join(', ')}. ` +
      `Valori ammessi: ${CARATTERISTICHE.join(', ')}, oppure ${NESSUNO}.`,
    )
  }
  return CARATTERISTICHE.filter((c) => nomi.includes(c))
}

export type Ammissione = { ammesso: true } | { ammesso: false; motivo: string }

/**
 * Il segmento di un fork (testo libero del digest, nella forma `<campo>: <valori>`) è ammesso se
 * nomina almeno una caratteristica attiva e nessuna spenta. Conta solo il nome intero del campo.
 */
export function segmentoAmmesso(segmento: string | undefined, attivi: readonly Caratteristica[]): Ammissione {
  if (attivi.length === 0) {
    return { ammesso: false, motivo: `Fork spento per questo esperimento (CICLO_SEGMENTI_FORK=${NESSUNO}).` }
  }
  const testo = (segmento ?? '').toLowerCase()
  const nominati = CARATTERISTICHE.filter((c) => new RegExp(`(^|[^a-z0-9_])${c}($|[^a-z0-9_])`).test(testo))
  const spenti = nominati.filter((c) => !attivi.includes(c))
  if (spenti.length > 0) {
    return {
      ammesso: false,
      motivo: `Il segmento «${segmento}» usa ${spenti.join(', ')}, che per questo esperimento non è ammesso ` +
        `(caratteristiche attive: ${attivi.join(', ')}).`,
    }
  }
  if (nominati.length === 0) {
    return {
      ammesso: false,
      motivo: `Il segmento «${segmento ?? ''}» non nomina una caratteristica: scrivilo come «<campo>: <valori>» ` +
        `con un campo tra ${attivi.join(', ')}.`,
    }
  }
  return { ammesso: true }
}
