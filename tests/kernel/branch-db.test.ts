import { describe, it, expect, afterEach } from 'vitest'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { branchDbEnvNames, getBranchDb, BranchDbNotProvisionedError } from '@/lib/kernel/branch-db'

const saved = { ...process.env }
let dbFile: string | null = null

afterEach(() => {
  process.env = { ...saved }
  if (dbFile) {
    for (const suffix of ['', '-shm', '-wal']) {
      try { rmSync(`${dbFile}${suffix}`, { force: true }) } catch {}
    }
    dbFile = null
  }
})

describe('branch-db (contratto)', () => {
  it('deriva i nomi delle env var per convenzione', () => {
    expect(branchDbEnvNames('rosso')).toEqual({
      urlVar: 'TURSO_BRANCH_ROSSO_URL',
      tokenVar: 'TURSO_BRANCH_ROSSO_TOKEN',
    })
  })
  it('getBranchDb lancia se le env non sono impostate', () => {
    delete process.env.TURSO_BRANCH_ROSSO_URL
    expect(() => getBranchDb('rosso')).toThrow(BranchDbNotProvisionedError)
  })
  it('getBranchDb costruisce un client quando le env ci sono', () => {
    dbFile = join(tmpdir(), `branch-rosso-${randomUUID()}.db`)
    process.env.TURSO_BRANCH_ROSSO_URL = `file:${dbFile}`
    const client = getBranchDb('rosso')
    try {
      expect(typeof client.execute).toBe('function')
    } finally {
      client.close()
    }
  })
})
