import type { BranchRow } from './branches'

export type DestinazioneHome =
  | { tipo: 'vuoto' }
  | { tipo: 'ramo'; id: string }
  | { tipo: 'lobby' }

export function destinazioneHome(rami: BranchRow[]): DestinazioneHome {
  if (rami.length === 0) return { tipo: 'vuoto' }
  if (rami.length === 1) return { tipo: 'ramo', id: rami[0].id }
  return { tipo: 'lobby' }
}
