import { NextRequest } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getSessionFromRequest } from '@/lib/auth'
import { apiResponse, apiError } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const VALID_JENJANG = ['AHLI_PERTAMA', 'AHLI_MUDA', 'AHLI_MADYA', 'AHLI_UTAMA'] as const
const VALID_JENIS   = ['SMA', 'SMK', 'SLB'] as const
type JenjangVal = typeof VALID_JENJANG[number]

// ── GET /api/jabatan/rekap ───────────────────────────────────
// Agregasi kebutuhan & ketersediaan guru per jabatan + jenjang.
// - Tanpa filter tabel relasi (wilayahId/jenisSekolah): gunakan Prisma groupBy (single-table SQL GROUP BY).
// - Dengan filter wilayahId/jenisSekolah: gunakan parameterized $queryRaw dengan JOIN sekolah + GROUP BY.
// Standar selisih: totalSelisih = totalKebutuhan - totalASN (+ = kurang, - = lebih).

export async function GET(req: NextRequest) {
  const session = await getSessionFromRequest(req)
  if (!session || !['BIRO', 'ADMIN', 'WILAYAH'].includes(session.role)) {
    return apiError('Forbidden', 403)
  }

  const { searchParams } = new URL(req.url)
  const jenjangRaw   = searchParams.get('jenjangJabatan')
  const jenisRaw     = searchParams.get('jenisSekolah')
  const requestedWil = searchParams.get('wilayahId')
  const periodeId    = searchParams.get('periodeId')

  const wilayahId = session.role === 'WILAYAH'
    ? (session.wilayahId ?? '__NONE__')
    : requestedWil

  const jenjang = jenjangRaw && (VALID_JENJANG as readonly string[]).includes(jenjangRaw)
    ? (jenjangRaw as JenjangVal)
    : null
  const jenisSekolah = jenisRaw && (VALID_JENIS as readonly string[]).includes(jenisRaw)
    ? jenisRaw
    : null

  try {
    // Kasus 1: Agregasi satu tabel (guru_jabatan) via Prisma groupBy
    if (!wilayahId && !jenisSekolah) {
      const grouped = await prisma.guruJabatan.groupBy({
        by: ['namaJabatan', 'jenjangJabatan', 'isBK'],
        where: {
          ...(jenjang ? { jenjangJabatan: jenjang } : {}),
          ...(periodeId ? { periodeId } : {}),
        },
        _count: { sekolahId: true },
        _sum: {
          kebutuhanGuru:  true,
          jumlahGuruPNS:  true,
          jumlahGuruPPPK: true,
        },
        orderBy: [{ namaJabatan: 'asc' }, { jenjangJabatan: 'asc' }],
      })

      const data = grouped.map(g => {
        const totalKebutuhan = Math.ceil(g._sum.kebutuhanGuru ?? 0)
        const totalPNS       = g._sum.jumlahGuruPNS ?? 0
        const totalPPPK      = g._sum.jumlahGuruPPPK ?? 0
        const totalASN       = totalPNS + totalPPPK
        const totalSelisih   = totalKebutuhan - totalASN
        return {
          namaJabatan:    g.namaJabatan,
          jenjangJabatan: g.jenjangJabatan,
          isBK:           g.isBK,
          jumlahSekolah:  g._count.sekolahId,
          totalKebutuhan,
          totalPNS,
          totalPPPK,
          totalASN,
          totalSelisih,
        }
      })

      return apiResponse(data)
    }

    // Kasus 2: Agregasi multi-tabel (guru_jabatan JOIN sekolah) via parameterized $queryRaw
    const conds: Prisma.Sql[] = [Prisma.sql`1 = 1`]
    if (jenjang)      conds.push(Prisma.sql`gj."jenjangJabatan"::text = ${jenjang}`)
    if (periodeId)    conds.push(Prisma.sql`gj."periodeId" = ${periodeId}`)
    if (wilayahId)    conds.push(Prisma.sql`s."wilayahId" = ${wilayahId}`)
    if (jenisSekolah) conds.push(Prisma.sql`s."jenisSekolah"::text = ${jenisSekolah}`)
    const whereSql = Prisma.join(conds, ' AND ')

    const rows = await prisma.$queryRaw<Array<{
      namaJabatan:    string
      jenjangJabatan: string
      isBK:           boolean
      jumlahSekolah:  bigint
      totalKebutuhan: number
      totalPNS:       bigint
      totalPPPK:      bigint
    }>>(Prisma.sql`
      SELECT
        gj."namaJabatan"                                    AS "namaJabatan",
        gj."jenjangJabatan"::text                           AS "jenjangJabatan",
        BOOL_OR(gj."isBK")                                  AS "isBK",
        COUNT(DISTINCT gj."sekolahId")                      AS "jumlahSekolah",
        COALESCE(SUM(CEIL(gj."kebutuhanGuru")), 0)::int     AS "totalKebutuhan",
        COALESCE(SUM(gj."jumlahGuruPNS"), 0)                AS "totalPNS",
        COALESCE(SUM(gj."jumlahGuruPPPK"), 0)               AS "totalPPPK"
      FROM guru_jabatan gj
      INNER JOIN sekolah s ON s.id = gj."sekolahId"
      WHERE ${whereSql}
      GROUP BY gj."namaJabatan", gj."jenjangJabatan"
      ORDER BY gj."namaJabatan" ASC, gj."jenjangJabatan" ASC
    `)

    const data = rows.map(r => {
      const totalKebutuhan = Number(r.totalKebutuhan)
      const totalPNS       = Number(r.totalPNS)
      const totalPPPK      = Number(r.totalPPPK)
      const totalASN       = totalPNS + totalPPPK
      const totalSelisih   = totalKebutuhan - totalASN
      return {
        namaJabatan:    r.namaJabatan,
        jenjangJabatan: r.jenjangJabatan,
        isBK:           Boolean(r.isBK),
        jumlahSekolah:  Number(r.jumlahSekolah),
        totalKebutuhan,
        totalPNS,
        totalPPPK,
        totalASN,
        totalSelisih,
      }
    })

    return apiResponse(data)
  } catch (e) {
    console.error('[GET /api/jabatan/rekap]', e)
    return apiError('Gagal memuat rekap jabatan', 500)
  }
}
