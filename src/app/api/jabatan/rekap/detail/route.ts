import { NextRequest } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getSessionFromRequest } from '@/lib/auth'
import { apiResponse, apiError } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const VALID_JENJANG = ['AHLI_PERTAMA', 'AHLI_MUDA', 'AHLI_MADYA', 'AHLI_UTAMA'] as const
const VALID_JENIS   = ['SMA', 'SMK', 'SLB'] as const

// ── GET /api/jabatan/rekap/detail ────────────────────────────
// Mengembalikan daftar sekolah yang melaporkan jabatan tertentu + summary
// menggunakan SQL JOIN + GROUP BY / agregasi PostgreSQL.
//
// Standar selisih: selisih = kebutuhan - tersedia
//   > 0 : Kekurangan guru (sekolahKurang)
//   < 0 : Kelebihan guru  (sekolahLebih)
//   = 0 : Terpenuhi       (sekolahCukup)

export async function GET(req: NextRequest) {
  const session = await getSessionFromRequest(req)
  if (!session || !['BIRO', 'ADMIN', 'WILAYAH'].includes(session.role)) {
    return apiError('Forbidden', 403)
  }

  const { searchParams } = new URL(req.url)
  const namaJabatan    = searchParams.get('namaJabatan')
  const jenjangRaw     = searchParams.get('jenjangJabatan')
  const jenisRaw       = searchParams.get('jenisSekolah')
  const requestedWil   = searchParams.get('wilayahId')
  const periodeId      = searchParams.get('periodeId')

  if (!namaJabatan) {
    return apiError('Parameter namaJabatan diperlukan', 400)
  }

  const wilayahId = session.role === 'WILAYAH'
    ? (session.wilayahId ?? '__NONE__')
    : requestedWil

  const jenjangJabatan = jenjangRaw && (VALID_JENJANG as readonly string[]).includes(jenjangRaw) ? jenjangRaw : null
  const jenisSekolah   = jenisRaw && (VALID_JENIS as readonly string[]).includes(jenisRaw) ? jenisRaw : null

  const conds: Prisma.Sql[] = [Prisma.sql`gj."namaJabatan" = ${namaJabatan}`]
  if (jenjangJabatan) conds.push(Prisma.sql`gj."jenjangJabatan"::text = ${jenjangJabatan}`)
  if (periodeId)      conds.push(Prisma.sql`gj."periodeId" = ${periodeId}`)
  if (wilayahId)      conds.push(Prisma.sql`s."wilayahId" = ${wilayahId}`)
  if (jenisSekolah)   conds.push(Prisma.sql`s."jenisSekolah"::text = ${jenisSekolah}`)
  const whereSql = Prisma.join(conds, ' AND ')

  try {
    const [detailRows, summaryRows] = await Promise.all([
      prisma.$queryRaw<Array<{
        guruJabatanId:        string
        sekolahId:            string
        namaSekolah:          string
        jenisSekolah:         string
        wilayah:              string
        jenjangJabatan:       string
        isBK:                 boolean
        jumlahGuruPNS:        number
        jumlahGuruPPPK:       number
        jamMengajarPerMinggu: number
        kebutuhanGuru:        number
        tersedia:             number
        selisih:              number
        statusData:           string
      }>>(Prisma.sql`
        SELECT
          gj.id                                                              AS "guruJabatanId",
          gj."sekolahId"                                                     AS "sekolahId",
          s.nama                                                             AS "namaSekolah",
          s."jenisSekolah"::text                                             AS "jenisSekolah",
          w.nama                                                             AS "wilayah",
          gj."jenjangJabatan"::text                                          AS "jenjangJabatan",
          gj."isBK"                                                          AS "isBK",
          gj."jumlahGuruPNS"                                                 AS "jumlahGuruPNS",
          gj."jumlahGuruPPPK"                                                AS "jumlahGuruPPPK",
          gj."jamMengajarPerMinggu"                                          AS "jamMengajarPerMinggu",
          CEIL(gj."kebutuhanGuru")::int                                      AS "kebutuhanGuru",
          (gj."jumlahGuruPNS" + gj."jumlahGuruPPPK")::int                    AS "tersedia",
          (CEIL(gj."kebutuhanGuru") - (gj."jumlahGuruPNS" + gj."jumlahGuruPPPK"))::int AS "selisih",
          s."statusData"::text                                               AS "statusData"
        FROM guru_jabatan gj
        INNER JOIN sekolah s ON s.id = gj."sekolahId"
        INNER JOIN wilayah w ON w.id = s."wilayahId"
        WHERE ${whereSql}
        ORDER BY s.nama ASC, gj."jenjangJabatan" ASC
      `),
      prisma.$queryRaw<Array<{
        jumlahSekolah:   bigint
        totalKebutuhan:  number
        totalPNS:        bigint
        totalPPPK:       bigint
        totalASN:        bigint
        totalSelisih:    number
        totalKekurangan: number
        totalKelebihan:  number
        sekolahKurang:   bigint
        sekolahLebih:    bigint
        sekolahCukup:    bigint
      }>>(Prisma.sql`
        SELECT
          COUNT(*)                                                                                       AS "jumlahSekolah",
          COALESCE(SUM(CEIL(gj."kebutuhanGuru")), 0)::int                                                AS "totalKebutuhan",
          COALESCE(SUM(gj."jumlahGuruPNS"), 0)                                                           AS "totalPNS",
          COALESCE(SUM(gj."jumlahGuruPPPK"), 0)                                                          AS "totalPPPK",
          COALESCE(SUM(gj."jumlahGuruPNS" + gj."jumlahGuruPPPK"), 0)                                     AS "totalASN",
          COALESCE(SUM(CEIL(gj."kebutuhanGuru") - (gj."jumlahGuruPNS" + gj."jumlahGuruPPPK")), 0)::int   AS "totalSelisih",
          COALESCE(SUM(GREATEST(CEIL(gj."kebutuhanGuru") - (gj."jumlahGuruPNS" + gj."jumlahGuruPPPK"), 0)), 0)::int AS "totalKekurangan",
          COALESCE(SUM(GREATEST((gj."jumlahGuruPNS" + gj."jumlahGuruPPPK") - CEIL(gj."kebutuhanGuru"), 0)), 0)::int AS "totalKelebihan",
          COUNT(*) FILTER (WHERE (CEIL(gj."kebutuhanGuru") - (gj."jumlahGuruPNS" + gj."jumlahGuruPPPK")) > 0)       AS "sekolahKurang",
          COUNT(*) FILTER (WHERE (CEIL(gj."kebutuhanGuru") - (gj."jumlahGuruPNS" + gj."jumlahGuruPPPK")) < 0)       AS "sekolahLebih",
          COUNT(*) FILTER (WHERE (CEIL(gj."kebutuhanGuru") - (gj."jumlahGuruPNS" + gj."jumlahGuruPPPK")) = 0)       AS "sekolahCukup"
        FROM guru_jabatan gj
        INNER JOIN sekolah s ON s.id = gj."sekolahId"
        WHERE ${whereSql}
      `),
    ])

    const data = detailRows.map(r => ({
      ...r,
      kebutuhanGuru: Number(r.kebutuhanGuru),
      tersedia:      Number(r.tersedia),
      selisih:       Number(r.selisih),
    }))

    const s = summaryRows[0]
    const summary = {
      jumlahSekolah:   Number(s?.jumlahSekolah ?? 0),
      totalKebutuhan:  Number(s?.totalKebutuhan ?? 0),
      totalPNS:        Number(s?.totalPNS ?? 0),
      totalPPPK:       Number(s?.totalPPPK ?? 0),
      totalASN:        Number(s?.totalASN ?? 0),
      totalSelisih:    Number(s?.totalSelisih ?? 0),
      totalKekurangan: Number(s?.totalKekurangan ?? 0),
      totalKelebihan:  Number(s?.totalKelebihan ?? 0),
      sekolahKurang:   Number(s?.sekolahKurang ?? 0),
      sekolahLebih:    Number(s?.sekolahLebih ?? 0),
      sekolahCukup:    Number(s?.sekolahCukup ?? 0),
    }

    return apiResponse({ data, summary })
  } catch (e) {
    console.error('[GET /api/jabatan/rekap/detail]', e)
    return apiError('Gagal memuat detail jabatan', 500)
  }
}
