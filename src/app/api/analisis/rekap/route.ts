import { NextRequest } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getSessionFromRequest } from '@/lib/auth'
import { apiResponse, apiError } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const VALID_JENJANG = ['AHLI_PERTAMA', 'AHLI_MUDA', 'AHLI_MADYA', 'AHLI_UTAMA'] as const
const VALID_JENIS   = ['SMA', 'SMK', 'SLB'] as const

// ── GET /api/analisis/rekap ───────────────────────────────────
// Rekap kebutuhan guru menggunakan SQL agregasi PostgreSQL (COUNT, SUM,
// JOIN, GROUP BY) dengan parameter aman (Prisma.sql).
//
// Standar selisih: selisih = kebutuhan - tersedia
//   > 0 : Kekurangan guru
//   < 0 : Kelebihan guru
//   = 0 : Kebutuhan terpenuhi
//
// Query params opsional:
//   ?periodeId=...&wilayahId=...&sekolahId=...&jenisSekolah=SMA|SMK|SLB
//   &jenjangJabatan=AHLI_PERTAMA|...&namaJabatan=...&mode=full
//
// Default (tanpa mode=full): mengembalikan array rekap per jabatan
// (backward-compatible dengan useAnalisisRekap).
// Dengan mode=full: mengembalikan { perJabatan, perSekolah, perWilayah, summary }.

export async function GET(req: NextRequest) {
  const session = await getSessionFromRequest(req)
  if (!session || !['BIRO', 'ADMIN', 'WILAYAH'].includes(session.role)) {
    return apiError('Forbidden', 403)
  }

  const { searchParams } = new URL(req.url)
  const periodeId      = searchParams.get('periodeId') || null
  const requestedWil   = searchParams.get('wilayahId') || null
  const sekolahId      = searchParams.get('sekolahId') || null
  const jenisRaw       = searchParams.get('jenisSekolah') || null
  const jenjangRaw     = searchParams.get('jenjangJabatan') || null
  const namaJabatan    = searchParams.get('namaJabatan')?.trim() || null
  const mode           = searchParams.get('mode') || null

  // Role WILAYAH selalu dibatasi hanya ke wilayah kewenangannya.
  const wilayahId = session.role === 'WILAYAH'
    ? (session.wilayahId ?? '__NONE__')
    : requestedWil

  const jenisSekolah   = jenisRaw && (VALID_JENIS as readonly string[]).includes(jenisRaw) ? jenisRaw : null
  const jenjangJabatan = jenjangRaw && (VALID_JENJANG as readonly string[]).includes(jenjangRaw) ? jenjangRaw : null

  const conditions: Prisma.Sql[] = [Prisma.sql`1 = 1`]
  if (periodeId)      conditions.push(Prisma.sql`gj."periodeId" = ${periodeId}`)
  if (wilayahId)      conditions.push(Prisma.sql`s."wilayahId" = ${wilayahId}`)
  if (sekolahId)      conditions.push(Prisma.sql`gj."sekolahId" = ${sekolahId}`)
  if (jenisSekolah)   conditions.push(Prisma.sql`s."jenisSekolah"::text = ${jenisSekolah}`)
  if (jenjangJabatan) conditions.push(Prisma.sql`gj."jenjangJabatan"::text = ${jenjangJabatan}`)
  if (namaJabatan)    conditions.push(Prisma.sql`gj."namaJabatan" ILIKE ${`%${namaJabatan}%`}`)

  const whereSql = Prisma.join(conditions, ' AND ')

  try {
    // 1. Agregasi multi-tabel (guru_jabatan JOIN sekolah) per jabatan + jenjang
    const jabatanRows = await prisma.$queryRaw<Array<{
      namaJabatan:    string
      jenjangJabatan: string
      isBK:           boolean
      jumlahSekolah:  bigint
      totalKebutuhan: number
      totalPNS:       bigint
      totalPPPK:      bigint
      totalTersedia:  bigint
      totalSelisih:   number
      totalKekurangan: number
      totalKelebihan:  number
    }>>(Prisma.sql`
      SELECT
        gj."namaJabatan"                                                       AS "namaJabatan",
        gj."jenjangJabatan"::text                                              AS "jenjangJabatan",
        BOOL_OR(gj."isBK")                                                     AS "isBK",
        COUNT(DISTINCT gj."sekolahId")                                         AS "jumlahSekolah",
        COALESCE(SUM(CEIL(gj."kebutuhanGuru")), 0)::int                        AS "totalKebutuhan",
        COALESCE(SUM(gj."jumlahGuruPNS"), 0)                                   AS "totalPNS",
        COALESCE(SUM(gj."jumlahGuruPPPK"), 0)                                  AS "totalPPPK",
        COALESCE(SUM(gj."jumlahGuruPNS" + gj."jumlahGuruPPPK"), 0)             AS "totalTersedia",
        COALESCE(SUM(CEIL(gj."kebutuhanGuru") - (gj."jumlahGuruPNS" + gj."jumlahGuruPPPK")), 0)::int AS "totalSelisih",
        COALESCE(SUM(GREATEST(CEIL(gj."kebutuhanGuru") - (gj."jumlahGuruPNS" + gj."jumlahGuruPPPK"), 0)), 0)::int AS "totalKekurangan",
        COALESCE(SUM(GREATEST((gj."jumlahGuruPNS" + gj."jumlahGuruPPPK") - CEIL(gj."kebutuhanGuru"), 0)), 0)::int AS "totalKelebihan"
      FROM guru_jabatan gj
      INNER JOIN sekolah s ON s.id = gj."sekolahId"
      WHERE ${whereSql}
      GROUP BY gj."namaJabatan", gj."jenjangJabatan"
      HAVING COUNT(DISTINCT gj."sekolahId") > 0
      ORDER BY gj."namaJabatan" ASC, gj."jenjangJabatan" ASC
    `)

    const perJabatan = jabatanRows.map(r => {
      const totalKebutuhan = Number(r.totalKebutuhan)
      const totalPNS       = Number(r.totalPNS)
      const totalPPPK      = Number(r.totalPPPK)
      const totalTersedia  = Number(r.totalTersedia)
      const totalSelisih   = totalKebutuhan - totalTersedia
      return {
        namaJabatan:     r.namaJabatan,
        jenjangJabatan:  r.jenjangJabatan,
        isBK:            Boolean(r.isBK),
        jumlahSekolah:   Number(r.jumlahSekolah),
        totalKebutuhan,
        totalTersedia,
        totalPNS,
        totalPPPK,
        totalASN:        totalTersedia,
        totalSelisih,
        totalKekurangan: totalSelisih > 0 ? totalSelisih : 0,
        totalKelebihan:  totalSelisih < 0 ? Math.abs(totalSelisih) : 0,
      }
    })

    if (mode !== 'full') {
      return apiResponse(perJabatan)
    }

    // 2. Agregasi multi-tabel per sekolah (sekolah JOIN wilayah LEFT JOIN guru_jabatan)
    const sekolahConds: Prisma.Sql[] = [Prisma.sql`1 = 1`]
    if (wilayahId)    sekolahConds.push(Prisma.sql`s."wilayahId" = ${wilayahId}`)
    if (sekolahId)    sekolahConds.push(Prisma.sql`s.id = ${sekolahId}`)
    if (jenisSekolah) sekolahConds.push(Prisma.sql`s."jenisSekolah"::text = ${jenisSekolah}`)
    const sekolahWhereSql = Prisma.join(sekolahConds, ' AND ')

    const gjJoinConds: Prisma.Sql[] = [Prisma.sql`gj."sekolahId" = s.id`]
    if (periodeId)      gjJoinConds.push(Prisma.sql`gj."periodeId" = ${periodeId}`)
    if (jenjangJabatan) gjJoinConds.push(Prisma.sql`gj."jenjangJabatan"::text = ${jenjangJabatan}`)
    if (namaJabatan)    gjJoinConds.push(Prisma.sql`gj."namaJabatan" ILIKE ${`%${namaJabatan}%`}`)
    const gjJoinSql = Prisma.join(gjJoinConds, ' AND ')

    const hasGjFilter = Boolean(periodeId || jenjangJabatan || namaJabatan)

    const sekolahRows = await prisma.$queryRaw<Array<{
      id:             string
      nama:           string
      jenisSekolah:   string
      statusData:     string
      wilayahId:      string
      wilayahNama:    string
      jumlahJabatan:  bigint
      kebutuhan:      number
      pns:            bigint
      pppk:           bigint
      totalASN:       bigint
    }>>(Prisma.sql`
      SELECT
        s.id                                                        AS "id",
        s.nama                                                      AS "nama",
        s."jenisSekolah"::text                                      AS "jenisSekolah",
        s."statusData"::text                                        AS "statusData",
        w.id                                                        AS "wilayahId",
        w.nama                                                      AS "wilayahNama",
        COUNT(gj.id)                                                AS "jumlahJabatan",
        COALESCE(SUM(CEIL(gj."kebutuhanGuru")), 0)::int             AS "kebutuhan",
        COALESCE(SUM(gj."jumlahGuruPNS"), 0)                        AS "pns",
        COALESCE(SUM(gj."jumlahGuruPPPK"), 0)                       AS "pppk",
        COALESCE(SUM(gj."jumlahGuruPNS" + gj."jumlahGuruPPPK"), 0)  AS "totalASN"
      FROM sekolah s
      INNER JOIN wilayah w ON w.id = s."wilayahId"
      LEFT JOIN guru_jabatan gj ON ${gjJoinSql}
      WHERE ${sekolahWhereSql}
      GROUP BY s.id, s.nama, s."jenisSekolah", s."statusData", w.id, w.nama
      ${hasGjFilter ? Prisma.sql`HAVING COUNT(gj.id) > 0` : Prisma.empty}
      ORDER BY w.nama ASC, s.nama ASC
    `)

    const perSekolah = sekolahRows.map(s => {
      const kebutuhan = Number(s.kebutuhan)
      const pns       = Number(s.pns)
      const pppk      = Number(s.pppk)
      const totalASN  = Number(s.totalASN)
      const selisih   = kebutuhan - totalASN
      return {
        id:           s.id,
        nama:         s.nama,
        jenisSekolah: s.jenisSekolah,
        statusData:   s.statusData,
        wilayah:      { id: s.wilayahId, nama: s.wilayahNama },
        jumlahJabatan: Number(s.jumlahJabatan),
        kebutuhan,
        pns,
        pppk,
        totalASN,
        selisih,
        kurang:       selisih > 0 ? selisih : 0,
        lebih:        selisih < 0 ? Math.abs(selisih) : 0,
      }
    })

    // 3. Agregasi multi-tabel per wilayah (wilayah JOIN sekolah LEFT JOIN guru_jabatan)
    const wilayahRows = await prisma.$queryRaw<Array<{
      wilayahId:     string
      wilayahNama:   string
      jumlahSekolah: bigint
      kebutuhan:     number
      pns:           bigint
      pppk:          bigint
      totalASN:      bigint
    }>>(Prisma.sql`
      SELECT
        w.id                                                        AS "wilayahId",
        w.nama                                                      AS "wilayahNama",
        COUNT(DISTINCT s.id)                                        AS "jumlahSekolah",
        COALESCE(SUM(CEIL(gj."kebutuhanGuru")), 0)::int             AS "kebutuhan",
        COALESCE(SUM(gj."jumlahGuruPNS"), 0)                        AS "pns",
        COALESCE(SUM(gj."jumlahGuruPPPK"), 0)                       AS "pppk",
        COALESCE(SUM(gj."jumlahGuruPNS" + gj."jumlahGuruPPPK"), 0)  AS "totalASN"
      FROM wilayah w
      INNER JOIN sekolah s ON s."wilayahId" = w.id
      LEFT JOIN guru_jabatan gj ON ${gjJoinSql}
      WHERE ${sekolahWhereSql}
      GROUP BY w.id, w.nama
      ${hasGjFilter ? Prisma.sql`HAVING COUNT(gj.id) > 0` : Prisma.empty}
      ORDER BY w.nama ASC
    `)

    const perWilayah = wilayahRows.map(w => {
      const kebutuhan = Number(w.kebutuhan)
      const pns       = Number(w.pns)
      const pppk      = Number(w.pppk)
      const totalASN  = Number(w.totalASN)
      const selisih   = kebutuhan - totalASN
      return {
        wilayahId:     w.wilayahId,
        wilayahNama:   w.wilayahNama,
        jumlahSekolah: Number(w.jumlahSekolah),
        kebutuhan,
        pns,
        pppk,
        totalASN,
        selisih,
        kurang:        selisih > 0 ? selisih : 0,
        lebih:         selisih < 0 ? Math.abs(selisih) : 0,
      }
    })

    const totalKebutuhan = perSekolah.reduce((acc, s) => acc + s.kebutuhan, 0)
    const totalPNS       = perSekolah.reduce((acc, s) => acc + s.pns, 0)
    const totalPPPK      = perSekolah.reduce((acc, s) => acc + s.pppk, 0)
    const totalASN       = totalPNS + totalPPPK
    const totalKekurangan = perSekolah.reduce((acc, s) => acc + s.kurang, 0)
    const totalKelebihan  = perSekolah.reduce((acc, s) => acc + s.lebih, 0)

    return apiResponse({
      perJabatan,
      perSekolah,
      perWilayah,
      summary: {
        totalSekolah:    perSekolah.length,
        totalJabatan:    perJabatan.length,
        totalKebutuhan,
        totalPNS,
        totalPPPK,
        totalASN,
        totalSelisih:    totalKebutuhan - totalASN,
        totalKekurangan,
        totalKelebihan,
        sekolahKurang:   perSekolah.filter(s => s.selisih > 0).length,
        sekolahLebih:    perSekolah.filter(s => s.selisih < 0).length,
        sekolahCukup:    perSekolah.filter(s => s.selisih === 0).length,
      },
    })
  } catch (e) {
    console.error('[GET /api/analisis/rekap]', e)
    return apiError('Gagal memuat rekap analisis kebutuhan guru', 500)
  }
}
