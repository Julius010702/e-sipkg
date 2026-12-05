import { NextRequest } from 'next/server'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { signToken } from '@/lib/auth'
import { apiError, apiResponse } from '@/lib/utils'
import { cookies } from 'next/headers'
import {
  checkRateLimit,
  recordFailedAttempt,
  clearAttempts,
  extractClientIp,
} from '@/lib/rateLimit'
import { verifyCaptchaChallenge } from '@/lib/captcha'
import { ROLE_COOKIE } from '@/lib/session-cookie'
import { logActivity } from '@/lib/activity-log'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { nip, password, captchaToken, captchaAnswer } = body as {
      nip?: string
      password?: string
      captchaToken?: string
      captchaAnswer?: string | number
    }

    if (!nip?.trim())      return apiError('NIP wajib diisi')
    if (!password?.trim()) return apiError('Password wajib diisi')

    const cleanNip = nip.trim()
    const clientIp = extractClientIp(req.headers)
    const nipKey   = `nip:${cleanNip}`
    const ipKey    = `ip:${clientIp}`

    // Rate limit ganda: per-NIP (5x gagal) dan per-IP (15x gagal) secara independen
    const nipLimit = checkRateLimit(nipKey)
    if (!nipLimit.allowed) {
      return apiError(
        `Terlalu banyak percobaan gagal untuk NIP ini. Coba lagi dalam ${Math.ceil((nipLimit.retryAfterSeconds ?? 0) / 60)} menit.`,
        429
      )
    }
    if (clientIp !== 'unknown') {
      const ipLimit = checkRateLimit(ipKey)
      if (!ipLimit.allowed) {
        return apiError(
          `Terlalu banyak percobaan login dari jaringan ini. Coba lagi dalam ${Math.ceil((ipLimit.retryAfterSeconds ?? 0) / 60)} menit.`,
          429
        )
      }
    }

    // Validasi CAPTCHA di server (signed token + single-use nonce + expiry)
    const captchaCheck = verifyCaptchaChallenge(captchaToken, captchaAnswer)
    if (!captchaCheck.valid) {
      recordFailedAttempt(nipKey, 5)
      if (clientIp !== 'unknown') recordFailedAttempt(ipKey, 15)
      return apiError(captchaCheck.reason || 'Verifikasi captcha gagal', 400)
    }

    const user = await prisma.user.findUnique({
      where: { nip: cleanNip },
      select: {
        id:        true,
        nip:       true,
        nama:      true,
        password:  true,
        role:      true,
        isAktif:   true,
        sekolahId: true,
        wilayahId: true,
      },
    })
    if (!user) {
      recordFailedAttempt(nipKey, 5)
      if (clientIp !== 'unknown') recordFailedAttempt(ipKey, 15)
      return apiError('NIP atau password salah', 401)
    }

    const valid = await bcrypt.compare(password, user.password)
    if (!valid) {
      recordFailedAttempt(nipKey, 5)
      if (clientIp !== 'unknown') recordFailedAttempt(ipKey, 15)
      return apiError('NIP atau password salah', 401)
    }

    if (user.isAktif === false) {
      return apiError('Akun Anda dinonaktifkan. Hubungi Administrator.', 403)
    }

    clearAttempts(nipKey)
    if (clientIp !== 'unknown') clearAttempts(ipKey)

    await logActivity(user.id, user.nama, 'Login ke sistem', user.sekolahId || undefined)

    const token = await signToken({
      id:        user.id,
      nip:       user.nip,
      nama:      user.nama,
      role:      user.role,
      sekolahId: user.sekolahId || undefined,
      wilayahId: user.wilayahId || undefined,
    })

    const cookieStore = cookies()
    cookieStore.set(ROLE_COOKIE[user.role as keyof typeof ROLE_COOKIE], token, {
      httpOnly: true,
      secure:   process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge:   60 * 60 * 24 * 7,
      path:     '/',
    })

    return apiResponse({
      id:        user.id,
      nip:       user.nip,
      nama:      user.nama,
      role:      user.role,
      sekolahId: user.sekolahId,
      wilayahId: user.wilayahId,
    })
  } catch (e) {
    console.error('[POST /api/auth/login] Unexpected error:', e instanceof Error ? e.message : 'unknown')
    return apiError('Server error', 500)
  }
}
