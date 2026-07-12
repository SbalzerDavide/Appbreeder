import { NextRequest, NextResponse } from 'next/server'
import { resolveRoute } from '@/lib/kernel/routing'
import { SESSION_COOKIE, ADMIN_COOKIE } from '@/lib/kernel/cookie-names'
import { INVITE_COOKIE } from '@/lib/kernel/invite'

export function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl
  const decision = resolveRoute({
    path: pathname,
    hasSession: Boolean(req.cookies.get(SESSION_COOKIE)?.value),
    hasInvite: Boolean(req.cookies.get(INVITE_COOKIE)?.value),
    inviteParam: searchParams.get('invite'),
    adminToken: searchParams.get('token'),
    adminCookie: req.cookies.get(ADMIN_COOKIE)?.value ?? null,
  })

  switch (decision.action) {
    case 'allow':
      return NextResponse.next()
    case 'redirect': {
      const url = req.nextUrl.clone(); url.pathname = decision.to; url.search = ''
      return NextResponse.redirect(url)
    }
    case 'setInviteAndRedirect': {
      const url = req.nextUrl.clone(); url.pathname = decision.to; url.search = ''
      const res = NextResponse.redirect(url)
      res.cookies.set(INVITE_COOKIE, '1', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 30 })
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
  // escluderebbe anche percorsi come '/apice'.
  matcher: ['/((?!api/|_next/static/|_next/image|favicon.ico|telemetry/).*)'],
}
