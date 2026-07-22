import { signToken, verifyToken } from './signed-token'

export const INVITE_COOKIE = 'exp_invited'
const INVITE_PURPOSE = 'experiment-loop-invite'
const INVITE_VALUE = 'accepted'

export function isValidInvite(code: string | null): boolean {
  const expected = process.env.INVITE_CODE
  if (!expected || !code) return false
  return code === expected
}

export async function createInviteCookie(): Promise<string> {
  const secret = process.env.INVITE_CODE
  if (!secret) throw new Error('INVITE_CODE non impostato')
  return signToken(secret, INVITE_PURPOSE, INVITE_VALUE)
}

export async function isValidInviteCookie(value: string | null | undefined): Promise<boolean> {
  return (await verifyToken(process.env.INVITE_CODE, INVITE_PURPOSE, value)) === INVITE_VALUE
}
