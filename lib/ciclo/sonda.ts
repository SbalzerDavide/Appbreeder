import type { Client } from '@libsql/client'
import { createUser, getUserByNickname, NicknameTakenError } from '../kernel/users'

/** Utente sonda dell'health check: escluso da ogni statistica (vedi estrai.ts). */
export const SONDA = 'hc_probe'

/** PIN della sonda: `SONDA_PIN` dall'ambiente, `9999` se assente. */
export function pinSonda(): string {
  return process.env.SONDA_PIN || '9999'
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
