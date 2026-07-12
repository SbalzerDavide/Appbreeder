import { isValidInvite } from './invite'

export type RouteCtx = {
  path: string
  hasSession: boolean
  hasInvite: boolean
  inviteParam: string | null
  adminToken: string | null
  adminCookie: string | null
}

export type RouteDecision =
  | { action: 'allow' }
  | { action: 'redirect'; to: string }
  | { action: 'setInviteAndRedirect'; to: string }
  | { action: 'setAdminCookieAndRedirect'; to: string }
  | { action: 'deny'; status: number }

export function resolveRoute(ctx: RouteCtx): RouteDecision {
  // 1. Admin: ?token= valido → cookie httpOnly una tantum + redirect senza query;
  //    le richieste successive passano con il solo cookie (il token non resta
  //    negli URL, nei log o nella cronologia).
  if (ctx.path.startsWith('/admin')) {
    const expected = process.env.ADMIN_TOKEN
    if (!expected) return { action: 'deny', status: 401 }
    if (ctx.adminToken === expected) return { action: 'setAdminCookieAndRedirect', to: ctx.path }
    if (ctx.adminCookie === expected) return { action: 'allow' }
    return { action: 'deny', status: 401 }
  }

  // 2. Pagina pubblica dell'invito.
  if (ctx.path === '/invito') return { action: 'allow' }

  // 3. Parametro invito valido in query → memorizzalo e manda a registrazione.
  if (!ctx.hasSession && isValidInvite(ctx.inviteParam)) {
    return { action: 'setInviteAndRedirect', to: '/register' }
  }

  // 4. Con sessione attiva: tutto permesso.
  if (ctx.hasSession) return { action: 'allow' }

  // 5. Senza sessione: register/login richiedono l'invito già acquisito.
  if (ctx.path === '/register' || ctx.path === '/login') {
    return ctx.hasInvite ? { action: 'allow' } : { action: 'redirect', to: '/invito' }
  }

  // 6. Qualsiasi altra pagina senza sessione → invito.
  return { action: 'redirect', to: '/invito' }
}
