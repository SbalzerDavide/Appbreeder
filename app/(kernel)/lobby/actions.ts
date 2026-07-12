'use server'
import { redirect } from 'next/navigation'
import { getDb } from '@/lib/kernel/db'
import { requireSession } from '@/lib/kernel/require-session'
import { setSessionBranch } from '@/lib/kernel/sessions'
import { getBranch } from '@/lib/kernel/branches'

export async function chooseBranch(formData: FormData): Promise<void> {
  const branchId = String(formData.get('branchId') ?? '')
  const session = await requireSession()
  const db = getDb()
  const branch = await getBranch(db, branchId)
  if (!branch || branch.status !== 'alive') redirect('/lobby')
  await setSessionBranch(db, session.id, branch!.id, branch!.current_generation)
  redirect(`/b/${branch!.id}`)
}
