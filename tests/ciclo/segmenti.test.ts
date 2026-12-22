import { describe, it, expect } from 'vitest'
import { CARATTERISTICHE, segmentiFork, segmentoAmmesso } from '@/lib/ciclo/segmenti'

describe('segmentiFork', () => {
  it('non impostata o vuota: tutte e quattro', () => {
    expect(segmentiFork({})).toEqual([...CARATTERISTICHE])
    expect(segmentiFork({ CICLO_SEGMENTI_FORK: '' })).toEqual([...CARATTERISTICHE])
    expect(segmentiFork({ CICLO_SEGMENTI_FORK: '   ' })).toEqual([...CARATTERISTICHE])
  })

  it('un elenco, con spazi e maiuscole, nell\'ordine canonico e senza doppioni', () => {
    expect(segmentiFork({ CICLO_SEGMENTI_FORK: 'sex' })).toEqual(['sex'])
    expect(segmentiFork({ CICLO_SEGMENTI_FORK: ' Education , sex,sex ' })).toEqual(['sex', 'education'])
  })

  it('«nessuno» spegne il fork', () => {
    expect(segmentiFork({ CICLO_SEGMENTI_FORK: 'nessuno' })).toEqual([])
    expect(segmentiFork({ CICLO_SEGMENTI_FORK: ' NESSUNO ' })).toEqual([])
  })

  it('un nome sconosciuto o «nessuno» insieme ad altro è un errore', () => {
    expect(() => segmentiFork({ CICLO_SEGMENTI_FORK: 'eta' })).toThrow(/CICLO_SEGMENTI_FORK.*eta/)
    expect(() => segmentiFork({ CICLO_SEGMENTI_FORK: 'sex,nessuno' })).toThrow(/nessuno/)
  })
})

describe('segmentoAmmesso', () => {
  it('ammesso se nomina almeno un campo attivo e nessuno spento', () => {
    expect(segmentoAmmesso('sex: F', ['sex'])).toEqual({ ammesso: true })
    expect(segmentoAmmesso('sex: F; education: laurea magistrale', ['sex', 'education'])).toEqual({ ammesso: true })
  })

  it('rifiuta un campo spento, anche accanto a uno attivo', () => {
    const r = segmentoAmmesso('sex: F e age_band: 55-64', ['sex'])
    expect(r.ammesso).toBe(false)
    expect(!r.ammesso && r.motivo).toMatch(/age_band/)
  })

  it('rifiuta un segmento che non nomina nessun campo, o mancante', () => {
    for (const s of ['donne', '', undefined]) {
      const r = segmentoAmmesso(s, ['sex'])
      expect(r.ammesso).toBe(false)
      expect(!r.ammesso && r.motivo).toMatch(/sex/)
    }
  })

  it('con il fork spento rifiuta tutto', () => {
    const r = segmentoAmmesso('sex: F', [])
    expect(r.ammesso).toBe(false)
    expect(!r.ammesso && r.motivo).toMatch(/CICLO_SEGMENTI_FORK/)
  })

  it('riconosce solo il nome intero del campo', () => {
    expect(segmentoAmmesso('sexy: sì', ['sex']).ammesso).toBe(false)
  })
})
