export const SEX = ['F', 'M', 'altro', 'preferisco non dire'] as const
export const AGE_BANDS = ['18-24', '25-34', '35-44', '45-54', '55-64', '65+'] as const
export const EDUCATION = [
  'licenza media', 'diploma', 'laurea triennale', 'laurea magistrale', 'dottorato', 'altro',
] as const
export const PROFESSION = [
  'studente', 'tecnico/IT', 'sanità', 'istruzione', 'commercio/servizi',
  'impiegato/ufficio', 'manuale/artigiano', 'creativo/design',
  'manager/imprenditore', 'non occupato', 'altro',
] as const

export type DemographicsInput = {
  sex: string
  ageBand: string
  education: string
  profession: string
}

export function isValidDemographics(d: DemographicsInput): boolean {
  return (
    (SEX as readonly string[]).includes(d.sex) &&
    (AGE_BANDS as readonly string[]).includes(d.ageBand) &&
    (EDUCATION as readonly string[]).includes(d.education) &&
    (PROFESSION as readonly string[]).includes(d.profession)
  )
}
