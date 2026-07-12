import { describe, it, expect } from 'vitest'
import { isValidDemographics, SEX, AGE_BANDS } from '@/lib/kernel/enums'

describe('enums demografici', () => {
  it('accetta valori validi', () => {
    expect(isValidDemographics({
      sex: SEX[0], ageBand: AGE_BANDS[0], education: 'diploma', profession: 'studente',
    })).toBe(true)
  })
  it('rifiuta un valore fuori lista', () => {
    expect(isValidDemographics({
      sex: 'xyz', ageBand: AGE_BANDS[0], education: 'diploma', profession: 'studente',
    })).toBe(false)
  })
  it('rifiuta campi mancanti', () => {
    expect(isValidDemographics({ sex: SEX[0], ageBand: '', education: '', profession: '' })).toBe(false)
  })
})
