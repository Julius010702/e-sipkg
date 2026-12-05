import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

// Standar selisih: selisih = kebutuhan - tersedia (+ = kurang, - = lebih, 0 = terpenuhi)
export async function GET() {
  try {
    const [jenisCounts, totalWilayah, guruAgg, wilayahRows] = await Promise.all([
      prisma.sekolah.groupBy({
        by: ['jenisSekolah'],
        _count: { _all: true },
      }),
      prisma.wilayah.count(),
      prisma.guruJabatan.aggregate({
        _sum: { jumlahGuruPNS: true, jumlahGuruPPPK: true, kebutuhanGuru: true },
      }),
      prisma.$queryRaw<Array<{
        nama:      string
        sekolah:   bigint
        kebutuhan: number
        pns:       bigint
        pppk:      bigint
      }>>(Prisma.sql`
        SELECT
          w.nama                                          AS "nama",
          COUNT(DISTINCT s.id)                            AS "sekolah",
          COALESCE(SUM(CEIL(gj."kebutuhanGuru")), 0)::int AS "kebutuhan",
          COALESCE(SUM(gj."jumlahGuruPNS"), 0)            AS "pns",
          COALESCE(SUM(gj."jumlahGuruPPPK"), 0)           AS "pppk"
        FROM wilayah w
        INNER JOIN sekolah s ON s."wilayahId" = w.id
        LEFT JOIN guru_jabatan gj ON gj."sekolahId" = s.id
        GROUP BY w.id, w.nama
        HAVING COUNT(DISTINCT s.id) > 0
        ORDER BY w.nama ASC
      `),
    ])

    const countByJenis = Object.fromEntries(jenisCounts.map(j => [j.jenisSekolah, j._count._all]))
    const totalSMA     = countByJenis.SMA ?? 0
    const totalSMK     = countByJenis.SMK ?? 0
    const totalSLB     = countByJenis.SLB ?? 0
    const totalSekolah = totalSMA + totalSMK + totalSLB

    const totalPNS       = guruAgg._sum.jumlahGuruPNS ?? 0
    const totalPPPK      = guruAgg._sum.jumlahGuruPPPK ?? 0
    const totalASN       = totalPNS + totalPPPK
    const totalKebutuhan = wilayahRows.reduce((s, w) => s + Number(w.kebutuhan), 0)
    const selisih        = totalKebutuhan - totalASN

    const rekapWilayah = wilayahRows.map(w => {
      const kebutuhan = Number(w.kebutuhan)
      const asn       = Number(w.pns) + Number(w.pppk)
      return {
        nama:      w.nama,
        sekolah:   Number(w.sekolah),
        kebutuhan,
        asn,
        selisih:   kebutuhan - asn,
      }
    })

    return NextResponse.json({
      data: {
        totalSekolah, totalSMA, totalSMK, totalSLB, totalWilayah,
        totalPNS, totalPPPK, totalASN, totalKebutuhan, selisih,
        rekapWilayah,
      },
    })
  } catch (e) {
    console.error('[GET /api/public/stats]', e)
    return NextResponse.json({ data: null }, { status: 500 })
  }
}
