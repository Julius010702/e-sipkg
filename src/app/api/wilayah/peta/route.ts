import { NextRequest } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { apiError } from '@/lib/utils'

// ── GET /api/wilayah/peta ──────────────────────────────────────
// Kebijakan akses: PUBLIK (dikonfirmasi — dipakai PetaWilayah di beranda publik `/`).
// Hanya mengembalikan data agregat tingkat Kab/Kota (tanpa PII, identitas guru,
// atau data akun/internal). Menggunakan SQL JOIN + GROUP BY dan pembulatan CEIL.
// Standar selisih: selisih = kebutuhan - totalASN (+ = kurang, - = lebih).
export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest) {
  try {
    const rows = await prisma.$queryRaw<Array<{
      id:            string
      nama:          string
      latitude:      number
      longitude:     number
      jumlahSekolah: bigint
      kebutuhan:     number
      pns:           bigint
      pppk:          bigint
    }>>(Prisma.sql`
      SELECT
        w.id                                             AS "id",
        w.nama                                           AS "nama",
        w.latitude                                       AS "latitude",
        w.longitude                                      AS "longitude",
        COUNT(DISTINCT s.id)                             AS "jumlahSekolah",
        COALESCE(SUM(CEIL(gj."kebutuhanGuru")), 0)::int  AS "kebutuhan",
        COALESCE(SUM(gj."jumlahGuruPNS"), 0)             AS "pns",
        COALESCE(SUM(gj."jumlahGuruPPPK"), 0)            AS "pppk"
      FROM wilayah w
      LEFT JOIN sekolah s ON s."wilayahId" = w.id
      LEFT JOIN guru_jabatan gj ON gj."sekolahId" = s.id
      WHERE w.latitude IS NOT NULL AND w.longitude IS NOT NULL
      GROUP BY w.id, w.nama, w.latitude, w.longitude
      ORDER BY w.nama ASC
    `)

    const data = rows.map(w => {
      const kebutuhan = Number(w.kebutuhan)
      const totalASN  = Number(w.pns) + Number(w.pppk)
      const selisih   = kebutuhan - totalASN
      return {
        id:            w.id,
        nama:          w.nama,
        latitude:      w.latitude,
        longitude:     w.longitude,
        jumlahSekolah: Number(w.jumlahSekolah),
        kebutuhan,
        totalASN,
        selisih,
        kurang:        selisih > 0 ? selisih : 0,
        lebih:         selisih < 0 ? Math.abs(selisih) : 0,
      }
    })

    return Response.json(
      { success: true, data },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (e) {
    console.error('[GET /api/wilayah/peta]', e)
    return apiError('Gagal memuat data peta wilayah', 500)
  }
}
