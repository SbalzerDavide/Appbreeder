export const BRANCH_ID_HEADER = 'x-experiment-branch-id'

export function branchIdFromPath(path: string | undefined): string | null {
  if (!path) return null
  const match = /^\/b\/([a-z0-9-]+)(?:\/|$)/.exec(path)
  return match?.[1] ?? null
}
