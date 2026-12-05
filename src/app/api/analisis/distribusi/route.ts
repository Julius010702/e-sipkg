import { NextRequest } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getSessionFromRequest } from '@/lib/auth'
import { apiResponse, apiError } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const VALID_JENJANG = ['AHLI_PERTAMA', 'AHLI_MUDA', 'AHLI_MADYA', 'AHLI_UTAMA'] as const
const VALID_JENIS   = ['SMA', 'SMK', 'SLB'] as const

// ── GET /api/analisis/distribusi ─────────────────────────────
// Menampilkan distribusi kekurangan (defisit) & kelebihan (surplus) guru
// menggunakan SQL agregasi PostgreSQL (JOIN + GROUP BY + SUM/COUNT).
//
// Standar selisih: selisih = kebutuhan - tersedia
//   > 0 : Kekurangan guru (defisit) -> sekolahDefisit
//   < 0 : Kelebihan guru (surplus)  -> sekolahSurplus
//   = 0 : Kebutuhan terpenuhi
//
// Query params opsional:
//   ?periodeId=...&wilayahId=...&sekolahId=...&jenisSekolah=SMA|SMK|SLB
//   &jenjangJabatan=AHLI_PERTAMA|...&namaJabatan=...&mode=full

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

  const wilayahId = session.role === 'WILAYAH'
    ? (session.wilayahId ?? '__NONE__')
    : requestedWil

  const jenisSekolah   = jenisRaw && (VALID_JENIS as readonly string[]).includes(jenisRaw) ? jenisRaw : null
  const jenjangJabatan = jenjangRaw && (VALID_JENJANG as readonly string[]).includes(jenjangRaw) ? jenjangRaw : null

  const gjConds: Prisma.Sql[] = [Prisma.sql`1 = 1`]
  if (periodeId)      gjConds.push(Prisma.sql`gj."periodeId" = ${periodeId}`)
  if (wilayahId)      gjConds.push(Prisma.sql`s."wilayahId" = ${wilayahId}`)
  if (sekolahId)      gjConds.push(Prisma.sql`gj."sekolahId" = ${sekolahId}`)
  if (jenisSekolah)   gjConds.push(Prisma.sql`s."jenisSekolah"::text = ${jenisSekolah}`)
  if (jenjangJabatan) gjConds.push(Prisma.sql`gj."jenjangJabatan"::text = ${jenjangJabatan}`)
  if (namaJabatan)    gjConds.push(Prisma.sql`gj."namaJabatan" ILIKE ${`%${namaJabatan}%`}`)
  const gjWhereSql = Prisma.join(gjConds, ' AND ')

  try {
    // 1. Agregasi per (namaJabatan, jenjangJabatan, sekolahId) di PostgreSQL
    //    supaya jika ada banyak periode yang dipilih, nilai per sekolah+jabatan tetap teragregasi rapi.
    const detailRows = await prisma.$queryRaw<Array<{
      namaJabatan:    string
      jenjangJabatan: string
      isBK:           boolean
      sekolahId:      string
      namaSekolah:    string
      wilayah:        string
      kebutuhan:      number
      tersedia:       bigint
      selisih:        number
    }>>(Prisma.sql`
      SELECT
        gj."namaJabatan"                                                       AS "namaJabatan",
        gj."jenjangJabatan"::text                                              AS "jenjangJabatan",
        BOOL_OR(gj."isBK")                                                     AS "isBK",
        s.id                                                                   AS "sekolahId",
        s.nama                                                                 AS "namaSekolah",
        w.nama                                                                 AS "wilayah",
        COALESCE(SUM(CEIL(gj."kebutuhanGuru")), 0)::int                        AS "kebutuhan",
        COALESCE(SUM(gj."jumlahGuruPNS" + gj."jumlahGuruPPPK"), 0)             AS "tersedia",
        COALESCE(SUM(CEIL(gj."kebutuhanGuru") - (gj."jumlahGuruPNS" + gj."jumlahGuruPPPK")), 0)::int AS "selisih"
      FROM guru_jabatan gj
      INNER JOIN sekolah s ON s.id = gj."sekolahId"
      INNER JOIN wilayah w ON w.id = s."wilayahId"
      WHERE ${gjWhereSql}
      GROUP BY gj."namaJabatan", gj."jenjangJabatan", s.id, s.nama, w.nama
      HAVING COALESCE(SUM(CEIL(gj."kebutuhanGuru") - (gj."jumlahGuruPNS" + gj."jumlahGuruPPPK")), 0) <> 0
      ORDER BY gj."namaJabatan" ASC, gj."jenjangJabatan" ASC, ABS(COALESCE(SUM(CEIL(gj."kebutuhanGuru") - (gj."jumlahGuruPNS" + gj."jumlahGuruPPPK")), 0)) DESC
    `)

    type SekolahEntry = {
      sekolahId:   string
      namaSekolah: string
      wilayah:     string
      nilai:       number // selalu positif (besaran kekurangan / kelebihan)
      selisih:     number // standar: + = kurang, - = lebih
    }

    const map = new Map<string, {
      namaJabatan:    string
      jenjangJabatan: string
      isBK:           boolean
      totalSurplus:   number
      totalDefisit:   number
      bisaDipindah:   number
      sekolahSurplus: SekolahEntry[]
      sekolahDefisit: SekolahEntry[]
    }>()

    for (const r of detailRows) {
      const key     = `${r.namaJabatan}|||${r.jenjangJabatan}`
      const selisih = Number(r.selisih)

      if (!map.has(key)) {
        map.set(key, {
          namaJabatan:    r.namaJabatan,
          jenjangJabatan: r.jenjangJabatan,
          isBK:           Boolean(r.isBK),
          totalSurplus:   0,
          totalDefisit:   0,
          bisaDipindah:   0,
          sekolahSurplus: [],
          sekolahDefisit: [],
        })
      }

      const entry = map.get(key)!
      const sekolahInfo: SekolahEntry = {
        sekolahId:   r.sekolahId,
        namaSekolah: r.namaSekolah,
        wilayah:     r.wilayah,
        nilai:       Math.abs(selisih),
        selisih,
      }

      // Standar: selisih = kebutuhan - tersedia
      // selisih > 0 => KEKURANGAN (defisit)
      // selisih < 0 => KELEBIHAN  (surplus)
      if (selisih > 0) {
        entry.totalDefisit += selisih
        entry.sekolahDefisit.push(sekolahInfo)
      } else if (selisih < 0) {
        entry.totalSurplus += Math.abs(selisih)
        entry.sekolahSurplus.push(sekolahInfo)
      }
    }

    const distribusi = Array.from(map.values())
      .map(d => ({
        ...d,
        bisaDipindah: Math.min(d.totalDefisit, d.totalSurplus),
      }))
      .filter(d => d.sekolahSurplus.length > 0 || d.sekolahDefisit.length > 0)
      .sort((a, b) => b.totalDefisit - a.totalDefisit || a.namaJabatan.localeCompare(b.namaJabatan))

    if (mode !== 'full') {
      return apiResponse(distribusi)
    }

    // 2. Agregasi per sekolah untuk tabel distribusi format ANJAB & ABK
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
      id:           string
      nama:         string
      jenisSekolah: string
      wilayahId:    string
      wilayahNama:  string
      kebutuhan:    number
      pns:          bigint
      pppk:         bigint
      totalASN:     bigint
    }>>(Prisma.sql`
      SELECT
        s.id                                                       AS "id",
        s.nama                                                     AS "nama",
        s."jenisSekolah"::text                                     AS "jenisSekolah",
        w.id                                                       AS "wilayahId",
        w.nama                                                     AS "wilayahNama",
        COALESCE(SUM(CEIL(gj."kebutuhanGuru")), 0)::int            AS "kebutuhan",
        COALESCE(SUM(gj."jumlahGuruPNS"), 0)                       AS "pns",
        COALESCE(SUM(gj."jumlahGuruPPPK"), 0)                      AS "pppk",
        COALESCE(SUM(gj."jumlahGuruPNS" + gj."jumlahGuruPPPK"), 0) AS "totalASN"
      FROM sekolah s
      INNER JOIN wilayah w ON w.id = s."wilayahId"
      LEFT JOIN guru_jabatan gj ON ${gjJoinSql}
      WHERE ${sekolahWhereSql}
      GROUP BY s.id, s.nama, s."jenisSekolah", w.id, w.nama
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
        wilayah:      { id: s.wilayahId, nama: s.wilayahNama },
        kebutuhan,
        pns,
        pppk,
        totalASN,
        selisih,
        kurang:       selisih > 0 ? selisih : 0,
        lebih:        selisih < 0 ? Math.abs(selisih) : 0,
      }
    })

    const rekomendasi = distribusi.filter(d => d.sekolahDefisit.length > 0 && d.sekolahSurplus.length > 0)

    return apiResponse({
      distribusi,
      rekomendasi,
      perSekolah,
      summary: {
        totalSekolah:    perSekolah.length,
        sekolahKurang:   perSekolah.filter(s => s.selisih > 0).length,
        sekolahLebih:    perSekolah.filter(s => s.selisih < 0).length,
        sekolahCukup:    perSekolah.filter(s => s.selisih === 0).length,
        totalKebutuhan:  perSekolah.reduce((a, s) => a + s.kebutuhan, 0),
        totalASN:        perSekolah.reduce((a, s) => a + s.totalASN, 0),
        totalKekurangan: perSekolah.reduce((a, s) => a + s.kurang, 0),
        totalKelebihan:  perSekolah.reduce((a, s) => a + s.lebih, 0),
        jabatanRotasi:   rekomendasi.length,
      },
    })
  } catch (e) {
    console.error('[GET /api/analisis/distribusi]', e)
    return apiError('Gagal memuat data distribusi guru', 500)
  }
}
