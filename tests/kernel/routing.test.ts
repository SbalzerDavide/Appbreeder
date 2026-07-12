import { describe, it, expect, afterEach } from 'vitest'
import { resolveRoute } from '@/lib/kernel/routing'
import { isValidInvite } from '@/lib/kernel/invite'

const saved = { ...process.env }
afterEach(() => { process.env = { ...saved } })

const ctx = (over: Partial<Parameters<typeof resolveRoute>[0]>) => ({
  path: '/', hasSession: false, hasInvite: false, inviteParam: null, adminToken: null, adminCookie: null, ...over,
})

describe('isValidInvite', () => {
  it('confronta con INVITE_CODE', () => {
    process.env.INVITE_CODE = 'apri-sesamo'
    expect(isValidInvite('apri-sesamo')).toBe(true)
    expect(isValidInvite('altro')).toBe(false)
    expect(isValidInvite(null)).toBe(false)
  })
})

describe('resolveRoute', () => {
  it('con sessione lascia passare le pagine normali', () => {
    expect(resolveRoute(ctx({ path: '/b/rosso', hasSession: true }))).toEqual({ action: 'allow' })
  })
  it('senza sessione né invito, verso una pagina protetta → redirect a /invito', () => {
    expect(resolveRoute(ctx({ path: '/b/rosso' }))).toEqual({ action: 'redirect', to: '/invito' })
  })
  it('parametro invito valido → set cookie e redirect a /register', () => {
    process.env.INVITE_CODE = 'ok'
    expect(resolveRoute(ctx({ path: '/', inviteParam: 'ok' })))
      .toEqual({ action: 'setInviteAndRedirect', to: '/register' })
  })
  it('con invito ma senza sessione, /register è permessa', () => {
    expect(resolveRoute(ctx({ path: '/register', hasInvite: true }))).toEqual({ action: 'allow' })
  })
  it('senza invito, /register → redirect a /invito', () => {
    expect(resolveRoute(ctx({ path: '/register' }))).toEqual({ action: 'redirect', to: '/invito' })
  })
  it('/invito è sempre pubblica', () => {
    expect(resolveRoute(ctx({ path: '/invito' }))).toEqual({ action: 'allow' })
  })
  it('admin senza token né cookie → deny 401', () => {
    process.env.ADMIN_TOKEN = 'segreto'
    expect(resolveRoute(ctx({ path: '/admin/lineage', hasSession: true }))).toEqual({ action: 'deny', status: 401 })
  })
  it('admin con ?token= valido → set-cookie e redirect allo stesso path senza query', () => {
    process.env.ADMIN_TOKEN = 'segreto'
    expect(resolveRoute(ctx({ path: '/admin/lineage', adminToken: 'segreto' })))
      .toEqual({ action: 'setAdminCookieAndRedirect', to: '/admin/lineage' })
  })
  it('admin con cookie valido → allow (nessun token in query richiesto)', () => {
    process.env.ADMIN_TOKEN = 'segreto'
    expect(resolveRoute(ctx({ path: '/admin/lineage', adminCookie: 'segreto' }))).toEqual({ action: 'allow' })
  })
  it('admin con token sbagliato → deny 401 (anche con cookie sbagliato)', () => {
    process.env.ADMIN_TOKEN = 'segreto'
    expect(resolveRoute(ctx({ path: '/admin/lineage', adminToken: 'no' }))).toEqual({ action: 'deny', status: 401 })
    expect(resolveRoute(ctx({ path: '/admin/lineage', adminToken: 'no', adminCookie: 'no' }))).toEqual({ action: 'deny', status: 401 })
  })
  it('admin con cookie sbagliato → deny 401', () => {
    process.env.ADMIN_TOKEN = 'segreto'
    expect(resolveRoute(ctx({ path: '/admin/lineage', adminCookie: 'scaduto' }))).toEqual({ action: 'deny', status: 401 })
  })
  it('admin senza ADMIN_TOKEN configurato → deny 401 sempre', () => {
    delete process.env.ADMIN_TOKEN
    expect(resolveRoute(ctx({ path: '/admin/lineage', adminToken: '', adminCookie: '' }))).toEqual({ action: 'deny', status: 401 })
  })
})
