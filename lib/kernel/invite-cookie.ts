import { cookies } from 'next/headers'
import { INVITE_COOKIE, isValidInviteCookie } from './invite'

export async function hasValidInviteCookie(): Promise<boolean> {
  const cookieStore = await cookies()
  return isValidInviteCookie(cookieStore.get(INVITE_COOKIE)?.value)
}
