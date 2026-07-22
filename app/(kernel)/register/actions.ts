'use server'
import { redirect } from 'next/navigation'
import { getDb } from '@/lib/kernel/db'
import { createUser, NicknameTakenError } from '@/lib/kernel/users'
import { createSession } from '@/lib/kernel/sessions'
import { setSessionCookie } from '@/lib/kernel/session-cookie'
import { isValidDemographics } from '@/lib/kernel/enums'
import { hasValidInviteCookie } from '@/lib/kernel/invite-cookie'

export async function register(formData: FormData): Promise<void> {
  if (!(await hasValidInviteCookie())) redirect('/invito')

  const nickname = String(formData.get('nickname') ?? '').trim()
  const pin = String(formData.get('pin') ?? '')
  const demo = {
    sex: String(formData.get('sex') ?? ''),
    ageBand: String(formData.get('ageBand') ?? ''),
    education: String(formData.get('education') ?? ''),
    profession: String(formData.get('profession') ?? ''),
  }
  const consent = formData.get('consent')

  if (
    nickname.length < 2 || nickname.length > 24 || pin.length < 4 || pin.length > 12 ||
    !consent || !isValidDemographics(demo)
  ) {
    redirect('/register?err=' + encodeURIComponent('Dati non validi o consenso mancante.'))
  }

  const db = getDb()
  try {
    const { id } = await createUser(db, { ...demo, nickname, pin })
    const token = await createSession(db, id)
    await setSessionCookie(token)
  } catch (e) {
    if (e instanceof NicknameTakenError) {
      redirect('/register?err=' + encodeURIComponent('Nickname già in uso.'))
    }
    throw e
  }
  redirect('/')
}
