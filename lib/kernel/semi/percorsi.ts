import path from 'node:path'
import { esperimentoAttivo } from '../esperimento'

type Ambiente = Record<string, string | undefined>

/** Cartella dei semi vivi (`rami/<id>/index.html`), assoluta: quella dell'esperimento attivo, se c'è. */
export function dirRami(env: Ambiente = process.env): string {
  const e = esperimentoAttivo(env)
  if (e) return path.join(e.radice, 'rami')
  return path.resolve(process.cwd(), env.RAMI_DIR || './rami')
}

/** Cartella della lineage (storico delle generazioni), assoluta: quella dell'esperimento attivo, se c'è. */
export function dirLineage(env: Ambiente = process.env): string {
  const e = esperimentoAttivo(env)
  if (e) return path.join(e.radice, 'lineage')
  return path.resolve(process.cwd(), env.LINEAGE_DIR || './lineage')
}

const ID_RAMO = /^[a-z0-9-]{1,32}$/

export function idValido(id: string): boolean {
  return ID_RAMO.test(id)
}
