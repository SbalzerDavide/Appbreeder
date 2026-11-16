import { NextRequest, NextResponse } from 'next/server'
import { resolveRoute } from '@/lib/kernel/routing'
import { SESSION_COOKIE, ADMIN_COOKIE } from '@/lib/kernel/cookie-names'
import { createInviteCookie, INVITE_COOKIE, isValidInviteCookie } from '@/lib/kernel/invite'
import { verifySessionCookieValue } from '@/lib/kernel/session-token'
import { BRANCH_ID_HEADER, branchIdFromPath } from '@/lib/kernel/branch-path'

export async function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl
  const [sessionToken, validInvite] = await Promise.all([
    verifySessionCookieValue(req.cookies.get(SESSION_COOKIE)?.value),
    isValidInviteCookie(req.cookies.get(INVITE_COOKIE)?.value),
  ])
  const decision = resolveRoute({
    path: pathname,
    hasSession: Boolean(sessionToken),
    hasInvite: validInvite,
    inviteParam: searchParams.get('invite'),
    adminToken: searchParams.get('token'),
    adminCookie: req.cookies.get(ADMIN_COOKIE)?.value ?? null,
  })

  switch (decision.action) {
    case 'allow': {
      const requestHeaders = new Headers(req.headers)
      const branchId = branchIdFromPath(pathname)
      if (branchId) requestHeaders.set(BRANCH_ID_HEADER, branchId)
      else requestHeaders.delete(BRANCH_ID_HEADER)
      return NextResponse.next({ request: { headers: requestHeaders } })
    }
    case 'redirect': {
      const url = req.nextUrl.clone(); url.pathname = decision.to; url.search = ''
      return NextResponse.redirect(url)
    }
    case 'setInviteAndRedirect': {
      const url = req.nextUrl.clone(); url.pathname = decision.to; url.search = ''
      const res = NextResponse.redirect(url)
      res.cookies.set(INVITE_COOKIE, await createInviteCookie(), {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 60 * 60 * 24 * 30,
      })
      return res
    }
    case 'setAdminCookieAndRedirect': {
      // Il token (già validato da resolveRoute) diventa un cookie httpOnly
      // e la query sparisce dall'URL con il redirect.
      const url = req.nextUrl.clone(); url.pathname = decision.to; url.search = ''
      const res = NextResponse.redirect(url)
      res.cookies.set(ADMIN_COOKIE, searchParams.get('token') ?? '', {
        httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/admin', maxAge: 60 * 60 * 24 * 30,
      })
      return res
    }
    case 'deny':
      return new NextResponse('Non autorizzato', { status: decision.status })
  }
}

export const config = {
  // Esclusioni in forma directory-safe (es. 'api/'): il prefisso nudo 'api'
  // escluderebbe anche percorsi come '/apice'. 'kernel/' sono asset statici pubblici
  // (cliente.js, font): non devono mai essere rediretti all'invito.
  matcher: ['/((?!api/|_next/static/|_next/image|favicon.ico|telemetry/|kernel/).*)'],
}
