import type { ReactNode } from 'react'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { BRANCH_ID_HEADER } from '@/lib/kernel/branch-path'
import { getBranch } from '@/lib/kernel/branches'
import { getDb } from '@/lib/kernel/db'
import { requireSession } from '@/lib/kernel/require-session'
import { setSessionBranch } from '@/lib/kernel/sessions'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export default async function BranchLayout({ children }: { children: ReactNode }) {
  const session = await requireSession()
  const branchId = (await headers()).get(BRANCH_ID_HEADER)
  if (!branchId) redirect('/lobby')

  const db = getDb()
  const branch = await getBranch(db, branchId)
  if (!branch || branch.status !== 'alive') redirect('/lobby')

  if (session.branch_id !== branch.id || session.generation !== branch.current_generation) {
    await setSessionBranch(db, session.id, branch.id, branch.current_generation)
  }

  return children
}
