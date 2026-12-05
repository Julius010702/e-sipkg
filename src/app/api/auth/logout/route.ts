import { NextRequest } from 'next/server'
import { cookies } from 'next/headers'
import { apiResponse } from '@/lib/utils'
import { ROLE_COOKIE, ALL_SESSION_COOKIES } from '@/lib/session-cookie'

export async function POST(req: NextRequest) {
  const cookieStore = cookies()

  let role: string | undefined
  try {
    const body = await req.json()
    role = body?.role
  } catch {
    role = undefined
  }

  const clearCookie = (name: string) => {
    cookieStore.set(name, '', {
      httpOnly: true,
      secure:   process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge:   0,
      path:     '/',
    })
  }

  if (role && role in ROLE_COOKIE) {
    clearCookie(ROLE_COOKIE[role as keyof typeof ROLE_COOKIE])
  } else {
    for (const name of ALL_SESSION_COOKIES) clearCookie(name)
  }

  return apiResponse({ message: 'Logout berhasil' })
}
