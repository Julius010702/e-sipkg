import crypto from 'crypto'

const CAPTCHA_TTL_MS = 2 * 60 * 1000 // 2 menit berlaku di server

function getSecret(): string {
  const s = process.env.NEXTAUTH_SECRET
  if (!s) throw new Error('NEXTAUTH_SECRET belum diset di .env')
  return s
}

// Simpan nonce yang sudah terpakai di globalThis agar tidak bisa di-replay
const globalForCaptcha = globalThis as unknown as {
  __esipkgUsedCaptchaNonces?: Map<string, number>
}

const usedNonces: Map<string, number> =
  globalForCaptcha.__esipkgUsedCaptchaNonces ?? new Map<string, number>()

if (!globalForCaptcha.__esipkgUsedCaptchaNonces) {
  globalForCaptcha.__esipkgUsedCaptchaNonces = usedNonces
}

function cleanupNonces(now: number) {
  if (usedNonces.size < 200) return
  for (const [nonce, exp] of Array.from(usedNonces.entries())) {
    if (now > exp) usedNonces.delete(nonce)
  }
}

function hmacSign(data: string): string {
  return crypto
    .createHmac('sha256', getSecret())
    .update(data)
    .digest('base64url')
}

function hashAnswer(answer: string, nonce: string): string {
  return crypto
    .createHmac('sha256', getSecret())
    .update(`${nonce}:${answer.trim()}`)
    .digest('base64url')
}

export function generateCaptchaChallenge(): {
  question: string
  captchaToken: string
  expiresInSeconds: number
} {
  const ops = ['+', '-', '×'] as const
  const op = ops[crypto.randomInt(0, ops.length)]
  let a: number
  let b: number
  let answer: number

  if (op === '+') {
    a = crypto.randomInt(10, 90)
    b = crypto.randomInt(10, 90)
    answer = a + b
  } else if (op === '-') {
    a = crypto.randomInt(30, 90)
    b = crypto.randomInt(1, a)
    answer = a - b
  } else {
    a = crypto.randomInt(2, 13)
    b = crypto.randomInt(2, 11)
    answer = a * b
  }

  const nonce = crypto.randomBytes(16).toString('base64url')
  const exp = Date.now() + CAPTCHA_TTL_MS
  const ansHash = hashAnswer(String(answer), nonce)

  const payloadB64 = Buffer.from(
    JSON.stringify({ n: nonce, h: ansHash, e: exp }),
    'utf8'
  ).toString('base64url')
  const sig = hmacSign(payloadB64)

  return {
    question: `${a} ${op} ${b} = ?`,
    captchaToken: `${payloadB64}.${sig}`,
    expiresInSeconds: Math.floor(CAPTCHA_TTL_MS / 1000),
  }
}

export function verifyCaptchaChallenge(
  captchaToken: string | undefined | null,
  captchaAnswer: string | number | undefined | null
): { valid: boolean; reason?: string } {
  if (!captchaToken || typeof captchaToken !== 'string') {
    return { valid: false, reason: 'Token verifikasi captcha tidak ditemukan. Muat ulang soal.' }
  }
  if (captchaAnswer === undefined || captchaAnswer === null || String(captchaAnswer).trim() === '') {
    return { valid: false, reason: 'Jawaban verifikasi captcha wajib diisi.' }
  }

  const parts = captchaToken.split('.')
  if (parts.length !== 2) {
    return { valid: false, reason: 'Token captcha tidak valid.' }
  }

  const [payloadB64, sig] = parts
  const expectedSig = hmacSign(payloadB64)

  const sigBuf = Buffer.from(sig, 'utf8')
  const expSigBuf = Buffer.from(expectedSig, 'utf8')
  if (sigBuf.length !== expSigBuf.length || !crypto.timingSafeEqual(sigBuf, expSigBuf)) {
    return { valid: false, reason: 'Tanda tangan captcha tidak valid.' }
  }

  let parsed: { n?: string; h?: string; e?: number }
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'))
  } catch {
    return { valid: false, reason: 'Format token captcha rusak.' }
  }

  const now = Date.now()
  if (!parsed.n || !parsed.h || typeof parsed.e !== 'number') {
    return { valid: false, reason: 'Data captcha tidak lengkap.' }
  }
  if (now > parsed.e) {
    return { valid: false, reason: 'Verifikasi captcha sudah kedaluwarsa. Silakan jawab soal baru.' }
  }

  cleanupNonces(now)
  if (usedNonces.has(parsed.n)) {
    return { valid: false, reason: 'Verifikasi captcha sudah pernah digunakan. Silakan jawab soal baru.' }
  }

  // Tandai nonce sebagai terpakai segera (single-use)
  usedNonces.set(parsed.n, parsed.e)

  const candidateHash = hashAnswer(String(captchaAnswer).trim(), parsed.n)
  const candBuf = Buffer.from(candidateHash, 'utf8')
  const targetBuf = Buffer.from(parsed.h, 'utf8')
  if (candBuf.length !== targetBuf.length || !crypto.timingSafeEqual(candBuf, targetBuf)) {
    return { valid: false, reason: 'Jawaban verifikasi captcha salah.' }
  }

  return { valid: true }
}
