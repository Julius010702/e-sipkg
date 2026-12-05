import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { jwtVerify } from 'jose'
import { cookieNameForPath, ROLE_COOKIE, type Role } from '@/lib/session-cookie'

const EXPECTED_ROLE_BY_COOKIE: Record<string, Role> = {
  [ROLE_COOKIE.ADMIN]:   'ADMIN',
  [ROLE_COOKIE.BIRO]:    'BIRO',
  [ROLE_COOKIE.WILAYAH]: 'WILAYAH',
  [ROLE_COOKIE.SEKOLAH]: 'SEKOLAH',
}

async function isValidRoleToken(token: string, expectedRole: Role): Promise<boolean> {
  const secret = process.env.NEXTAUTH_SECRET
  if (!secret) return false
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret))
    return payload.role === expectedRole && typeof payload.id === 'string'
  } catch {
    return false
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  // ── 1. Blokir path traversal (../../etc/passwd) ──────────
  if (pathname.includes('..') || pathname.includes('%2e%2e') || pathname.includes('%252e')) {
    return new NextResponse('Forbidden', { status: 403 })
  }

  // ── 2. Blokir akses file system Windows/Linux sensitif ───
  const blocked = [
    'system.ini', 'win.ini', '/etc/passwd', '/etc/shadow',
    'web.xml', 'WEB-INF', '.env', '.git', 'package.json',
    'node_modules',
  ]
  const lowerPath = pathname.toLowerCase()
  for (const b of blocked) {
    if (lowerPath.includes(b.toLowerCase())) {
      return new NextResponse('Forbidden', { status: 403 })
    }
  }

  // ── 3. Blokir SSI injection (<!--#EXEC cmd) ───────────────
  const url = request.url
  if (url.includes('#EXEC') || url.includes('%23EXEC') || url.includes('cmd=')) {
    return new NextResponse('Forbidden', { status: 403 })
  }

  // ── 4. Validasi parameter w= di _next/image ───────────────
  if (pathname === '/_next/image') {
    const w = request.nextUrl.searchParams.get('w')
    const validWidths = ['16', '32', '48', '64', '96', '128', '256', '384', '640', '750', '828', '1080', '1200', '1920', '2048', '3840']
    if (w && !validWidths.includes(w)) {
      return new NextResponse('Bad Request', { status: 400 })
    }

    const imgUrl = request.nextUrl.searchParams.get('url')
    if (imgUrl && (
      imgUrl.startsWith('http') ||
      imgUrl.startsWith('//') ||
      imgUrl.includes('..') ||
      imgUrl.includes('owasp') ||
      !imgUrl.startsWith('/')
    )) {
      return new NextResponse('Bad Request', { status: 400 })
    }
  }

  // ── 5. Auth guard & validasi JWT + role untuk route halaman terproteksi ──
  const protectedPaths = ['/admin', '/biro', '/wilayah', '/dashboard', '/guru', '/laporan', '/profil']
  const isProtected = protectedPaths.some(p => pathname === p || pathname.startsWith(p + '/'))
  const isPublic =
    pathname === '/' ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api/public') ||
    pathname.startsWith('/logo') ||
    /\.(jpg|jpeg|png|gif|webp|svg|ico)$/i.test(pathname)

  if (isProtected && !isPublic) {
    const cookieName   = cookieNameForPath(pathname)
    const expectedRole = EXPECTED_ROLE_BY_COOKIE[cookieName]
    const token        = request.cookies.get(cookieName)?.value

    if (!token || !expectedRole || !(await isValidRoleToken(token, expectedRole))) {
      const loginUrl = new URL('/login', request.url)
      const redirectRes = NextResponse.redirect(loginUrl)
      if (token) {
        redirectRes.cookies.set(cookieName, '', {
          httpOnly: true,
          secure:   process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          maxAge:   0,
          path:     '/',
        })
      }
      return redirectRes
    }
  }

  // Teruskan path saat ini via header untuk Server Component getSession()
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-pathname', pathname)
  const response = NextResponse.next({ request: { headers: requestHeaders } })

  // ── 6. Security headers di setiap response ────────────────
  response.headers.set('X-Content-Type-Options', 'nosniff')
  response.headers.set('X-Frame-Options', 'DENY')
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')

  return response
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico).*)',
    '/_next/image',
  ],
}
