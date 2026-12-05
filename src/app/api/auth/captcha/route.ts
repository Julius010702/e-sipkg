import { NextResponse } from 'next/server'
import { generateCaptchaChallenge } from '@/lib/captcha'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const challenge = generateCaptchaChallenge()
    return NextResponse.json(
      { success: true, data: challenge },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          Pragma: 'no-cache',
          Expires: '0',
        },
      }
    )
  } catch (e) {
    console.error('[GET /api/auth/captcha]', e)
    return NextResponse.json(
      { success: false, error: 'Gagal membuat soal verifikasi' },
      { status: 500 }
    )
  }
}
