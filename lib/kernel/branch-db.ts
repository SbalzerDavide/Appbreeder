import { createClient, type Client } from '@libsql/client'

export class BranchDbNotProvisionedError extends Error {
  constructor(branchId: string) {
    super(`DB del ramo non provisionato: ${branchId}`)
    this.name = 'BranchDbNotProvisionedError'
  }
}

export function branchDbEnvNames(branchId: string): { urlVar: string; tokenVar: string } {
  const key = branchId.toUpperCase()
  return { urlVar: `TURSO_BRANCH_${key}_URL`, tokenVar: `TURSO_BRANCH_${key}_TOKEN` }
}

export function getBranchDb(branchId: string): Client {
  const { urlVar, tokenVar } = branchDbEnvNames(branchId)
  const url = process.env[urlVar]
  if (!url) throw new BranchDbNotProvisionedError(branchId)
  return createClient({ url, authToken: process.env[tokenVar] })
}
