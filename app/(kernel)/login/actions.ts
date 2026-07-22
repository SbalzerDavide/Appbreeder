'use server'
import { redirect } from 'next/navigation'
import { getDb } from '@/lib/kernel/db'
import { getUserByNickname } from '@/lib/kernel/users'
import { verifyPin } from '@/lib/kernel/auth'
import { createSession } from '@/lib/kernel/sessions'
import { setSessionCookie } from '@/lib/kernel/session-cookie'
import { clearLoginAttempts, consumeLoginAttempt } from '@/lib/kernel/login-rate-limit'

// Hash/salt fittizi costanti: su nickname sconosciuto si esegue comunque una verifica
// scrypt per pareggiare i tempi di risposta (niente oracolo "il nickname esiste").
const DUMMY_HASH =
  '0000000000000000000000000000000000000000000000000000000000000000' +
  '0000000000000000000000000000000000000000000000000000000000000000'
const DUMMY_SALT = '00000000000000000000000000000000'

export async function login(formData: FormData): Promise<void> {
  const nickname = String(formData.get('nickname') ?? '').trim()
  const pin = String(formData.get('pin') ?? '')
  const invalid = nickname.length < 2 || nickname.length > 24 || pin.length < 4 || pin.length > 12
  const db = getDb()
  if (invalid || !(await consumeLoginAttempt(db, nickname))) {
    redirect('/login?err=' + encodeURIComponent('Nickname o PIN errati.'))
  }
  const user = await getUserByNickname(db, nickname)
  if (!user) {
    verifyPin(pin, DUMMY_HASH, DUMMY_SALT) // equalizzazione dei tempi
    redirect('/login?err=' + encodeURIComponent('Nickname o PIN errati.'))
  }
  if (!verifyPin(pin, user.pin_hash, user.pin_salt)) {
    redirect('/login?err=' + encodeURIComponent('Nickname o PIN errati.'))
  }
  await clearLoginAttempts(db, nickname)
  const token = await createSession(db, user.id)
  await setSessionCookie(token)
  redirect('/')
}
