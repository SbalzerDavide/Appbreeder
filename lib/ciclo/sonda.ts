import type { Client } from '@libsql/client'
import { createUser, getUserByNickname, NICKNAME_SONDA, NicknameTakenError } from '../kernel/users'

/**
 * Utente sonda dell'health check: escluso da ogni statistica (vedi estrai.ts), riservato
 * (la registrazione pubblica lo rifiuta).
 */
export const SONDA = NICKNAME_SONDA
export const PIN_SONDA_LOCALE = '9999'

/**
 * PIN della sonda: `SONDA_PIN` dall'ambiente. Il default `9999` vale solo con un DB locale
 * (`TURSO_KERNEL_URL` assente o `file:`): con un DB remoto chiunque conosca il default entrerebbe
 * come sonda, quindi serve un `SONDA_PIN` vero e qui si lancia un errore.
 */
export function pinSonda(env: Record<string, string | undefined> = process.env): string {
  const pin = env.SONDA_PIN
  const url = env.TURSO_KERNEL_URL
  const remoto = url !== undefined && url !== '' && !/^(file:|:memory:)/.test(url)
  if (remoto && (!pin || pin === PIN_SONDA_LOCALE)) {
    throw new Error(
      `SONDA_PIN non impostata (o lasciata a ${PIN_SONDA_LOCALE}) con un DB kernel remoto (${url?.split('?')[0]}): ` +
      'imposta un PIN segreto per la sonda dell\'health check.'
    )
  }
  return pin || PIN_SONDA_LOCALE
}

/** Crea l'utente sonda `hc_probe` se manca, con il PIN hashato come per gli utenti veri. */
export async function assicuraSonda(db: Client, pin: string = pinSonda()): Promise<void> {
  if (await getUserByNickname(db, SONDA)) return
  try {
    await createUser(db, {
      nickname: SONDA,
      pin,
      sex: 'preferisco non dire',
      ageBand: '35-44',
      education: 'altro',
      profession: 'altro',
    })
  } catch (e) {
    // Creata nel frattempo da un altro processo: va bene lo stesso.
    if (!(e instanceof NicknameTakenError)) throw e
  }
}

/**
 * I documenti creati dalla sonda (health check) non sono memoria del ramo, a meno che una persona li
 * abbia poi modificati: allora sono stato condiviso (per esempio i pezzi di partenza che un seme posa
 * alla prima visita, e la prima visita è stata della sonda).
 */
export const ID_SONDA = `(SELECT id FROM users WHERE nickname = '${SONDA}')`
export const DOC_SENZA_SONDA = `(autore_utente NOT IN ${ID_SONDA} OR
  (modificato_da_utente IS NOT NULL AND modificato_da_utente NOT IN ${ID_SONDA}))`
