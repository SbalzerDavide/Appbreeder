export const INVITE_COOKIE = 'exp_invited'

export function isValidInvite(code: string | null): boolean {
  const expected = process.env.INVITE_CODE
  if (!expected || !code) return false
  return code === expected
}
