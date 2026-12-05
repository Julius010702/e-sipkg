// src/lib/rateLimit.ts
// Rate limiter persisten di globalThis (tahan HMR/reload modul di Next.js)
// Mendukung pembatasan ganda: per-NIP dan per-IP secara independen.

interface Attempt {
  count: number
  firstAttempt: number
  blockedUntil?: number
}

const globalForRateLimit = globalThis as unknown as {
  __esipkgRateLimitMap?: Map<string, Attempt>
  __esipkgRateLimitTimer?: ReturnType<typeof setInterval>
}

const attempts: Map<string, Attempt> =
  globalForRateLimit.__esipkgRateLimitMap ?? new Map<string, Attempt>()

if (!globalForRateLimit.__esipkgRateLimitMap) {
  globalForRateLimit.__esipkgRateLimitMap = attempts
}

const DEFAULT_MAX_ATTEMPTS = 5
const WINDOW_MS = 15 * 60 * 1000 // 15 menit
const BLOCK_MS  = 15 * 60 * 1000 // blokir 15 menit setelah melebihi batas

if (!globalForRateLimit.__esipkgRateLimitTimer) {
  const timer = setInterval(() => {
    const now = Date.now()
    for (const [key, a] of Array.from(attempts.entries())) {
      if (now - a.firstAttempt > WINDOW_MS && (!a.blockedUntil || now > a.blockedUntil)) {
        attempts.delete(key)
      }
    }
  }, 30 * 60 * 1000)
  // Pastikan timer tidak menahan proses exit saat build/test
  if (typeof timer === 'object' && 'unref' in timer && typeof timer.unref === 'function') {
    timer.unref()
  }
  globalForRateLimit.__esipkgRateLimitTimer = timer
}

export function checkRateLimit(
  key: string
): { allowed: boolean; retryAfterSeconds?: number; remaining?: number } {
  const now = Date.now()
  const a = attempts.get(key)

  if (!a) return { allowed: true, remaining: DEFAULT_MAX_ATTEMPTS }

  if (a.blockedUntil && now < a.blockedUntil) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((a.blockedUntil - now) / 1000),
      remaining: 0,
    }
  }

  if (now - a.firstAttempt > WINDOW_MS) {
    attempts.delete(key)
    return { allowed: true, remaining: DEFAULT_MAX_ATTEMPTS }
  }

  return { allowed: true, remaining: Math.max(0, DEFAULT_MAX_ATTEMPTS - a.count) }
}

export function recordFailedAttempt(key: string, maxAttempts = DEFAULT_MAX_ATTEMPTS) {
  const now = Date.now()
  const a = attempts.get(key)

  if (!a || now - a.firstAttempt > WINDOW_MS) {
    attempts.set(key, { count: 1, firstAttempt: now })
    return
  }

  a.count += 1
  if (a.count >= maxAttempts) {
    a.blockedUntil = now + BLOCK_MS
  }
  attempts.set(key, a)
}

export function clearAttempts(key: string) {
  attempts.delete(key)
}

export function extractClientIp(headers: Headers): string {
  const realIp = headers.get('x-real-ip')?.trim()
  if (realIp) return realIp
  const fwd = headers.get('x-forwarded-for')
  if (fwd) {
    const first = fwd.split(',')[0]?.trim()
    if (first) return first
  }
  return 'unknown'
}
