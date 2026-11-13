import path from 'node:path'

/** Cartella dei semi vivi (`rami/<id>/index.html`), assoluta. */
export function dirRami(): string {
  return path.resolve(process.cwd(), process.env.RAMI_DIR ?? './rami')
}

/** Cartella della lineage (storico delle generazioni), assoluta. */
export function dirLineage(): string {
  return path.resolve(process.cwd(), process.env.LINEAGE_DIR ?? './lineage')
}

const ID_RAMO = /^[a-z0-9-]{1,32}$/

export function idValido(id: string): boolean {
  return ID_RAMO.test(id)
}
