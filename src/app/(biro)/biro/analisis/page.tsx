import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import AnalisisClient from './AnalisisClient'

export const dynamic = 'force-dynamic'

export default async function AnalisisPage() {
  const [periodeList, wilayahList, sekolahOptions, jabatanMaster, sekolahRows, jabatanRows] = await Promise.all([
    prisma.periodeLaporan.findMany({
      orderBy: [{ tahunAjaran: 'desc' }, { semester: 'asc' }],
      select: { id: true, nama: true, tahunAjaran: true, semester: true, isAktif: true },
    }),
    prisma.wilayah.findMany({
      orderBy: { nama: 'asc' },
      select: { id: true, nama: true },
    }),
    prisma.sekolah.findMany({
      orderBy: { nama: 'asc' },
      select: { id: true, nama: true, jenisSekolah: true, wilayahId: true },
    }),
    prisma.guruJabatan.findMany({
      distinct: ['namaJabatan'],
      select: { namaJabatan: true },
      orderBy: { namaJabatan: 'asc' },
    }),
    prisma.$queryRaw<Array<{
      id:            string
      nama:          string
      jenisSekolah:  string
      statusData:    string
      wilayahId:     string
      wilayahNama:   string
      jumlahJabatan: bigint
      kebutuhan:     number
      pns:           bigint
      pppk:          bigint
      totalASN:      bigint
    }>>(Prisma.sql`
      SELECT
        s.id                                                       AS "id",
        s.nama                                                     AS "nama",
        s."jenisSekolah"::text                                     AS "jenisSekolah",
        s."statusData"::text                                       AS "statusData",
        w.id                                                       AS "wilayahId",
        w.nama                                                     AS "wilayahNama",
        COUNT(gj.id)                                               AS "jumlahJabatan",
        COALESCE(SUM(CEIL(gj."kebutuhanGuru")), 0)::int            AS "kebutuhan",
        COALESCE(SUM(gj."jumlahGuruPNS"), 0)                       AS "pns",
        COALESCE(SUM(gj."jumlahGuruPPPK"), 0)                      AS "pppk",
        COALESCE(SUM(gj."jumlahGuruPNS" + gj."jumlahGuruPPPK"), 0) AS "totalASN"
      FROM sekolah s
      INNER JOIN wilayah w ON w.id = s."wilayahId"
      LEFT JOIN guru_jabatan gj ON gj."sekolahId" = s.id
      GROUP BY s.id, s.nama, s."jenisSekolah", s."statusData", w.id, w.nama
      ORDER BY w.nama ASC, s.nama ASC
    `),
    prisma.$queryRaw<Array<{
      namaJabatan:    string
      jenjangJabatan: string
      isBK:           boolean
      jumlahSekolah:  bigint
      totalKebutuhan: number
      totalPNS:       bigint
      totalPPPK:      bigint
      totalTersedia:  bigint
    }>>(Prisma.sql`
      SELECT
        gj."namaJabatan"                                           AS "namaJabatan",
        gj."jenjangJabatan"::text                                  AS "jenjangJabatan",
        BOOL_OR(gj."isBK")                                         AS "isBK",
        COUNT(DISTINCT gj."sekolahId")                             AS "jumlahSekolah",
        COALESCE(SUM(CEIL(gj."kebutuhanGuru")), 0)::int            AS "totalKebutuhan",
        COALESCE(SUM(gj."jumlahGuruPNS"), 0)                       AS "totalPNS",
        COALESCE(SUM(gj."jumlahGuruPPPK"), 0)                      AS "totalPPPK",
        COALESCE(SUM(gj."jumlahGuruPNS" + gj."jumlahGuruPPPK"), 0) AS "totalTersedia"
      FROM guru_jabatan gj
      GROUP BY gj."namaJabatan", gj."jenjangJabatan"
      HAVING COUNT(DISTINCT gj."sekolahId") > 0
      ORDER BY gj."namaJabatan" ASC, gj."jenjangJabatan" ASC
    `),
  ])

  const perSekolah = sekolahRows.map(s => {
    const kebutuhan = Number(s.kebutuhan)
    const pns       = Number(s.pns)
    const pppk      = Number(s.pppk)
    const totalASN  = Number(s.totalASN)
    const selisih   = kebutuhan - totalASN
    return {
      id:            s.id,
      nama:          s.nama,
      jenisSekolah:  s.jenisSekolah,
      statusData:    s.statusData,
      wilayah:       { id: s.wilayahId, nama: s.wilayahNama },
      jumlahJabatan: Number(s.jumlahJabatan),
      kebutuhan,
      pns,
      pppk,
      totalASN,
      selisih,
      kurang:        selisih > 0 ? selisih : 0,
      lebih:         selisih < 0 ? Math.abs(selisih) : 0,
    }
  })

  const perJabatan = jabatanRows.map(j => {
    const totalKebutuhan = Number(j.totalKebutuhan)
    const totalPNS       = Number(j.totalPNS)
    const totalPPPK      = Number(j.totalPPPK)
    const totalTersedia  = Number(j.totalTersedia)
    const totalSelisih   = totalKebutuhan - totalTersedia
    return {
      namaJabatan:     j.namaJabatan,
      jenjangJabatan:  j.jenjangJabatan,
      isBK:            Boolean(j.isBK),
      jumlahSekolah:   Number(j.jumlahSekolah),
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

  const totalKebutuhan  = perSekolah.reduce((a, s) => a + s.kebutuhan, 0)
  const totalPNS        = perSekolah.reduce((a, s) => a + s.pns, 0)
  const totalPPPK       = perSekolah.reduce((a, s) => a + s.pppk, 0)
  const totalASN        = totalPNS + totalPPPK
  const totalKekurangan = perSekolah.reduce((a, s) => a + s.kurang, 0)
  const totalKelebihan  = perSekolah.reduce((a, s) => a + s.lebih, 0)

  return (
    <AnalisisClient
      periodeList={periodeList}
      wilayahList={wilayahList}
      sekolahList={sekolahOptions.map(s => ({
        id: s.id,
        nama: s.nama,
        jenisSekolah: s.jenisSekolah as string,
        wilayahId: s.wilayahId,
      }))}
      jabatanNames={jabatanMaster.map(j => j.namaJabatan)}
      initialData={{
        perJabatan,
        perSekolah,
        summary: {
          totalSekolah: perSekolah.length,
          totalJabatan: perJabatan.length,
          totalKebutuhan,
          totalPNS,
          totalPPPK,
          totalASN,
          totalSelisih: totalKebutuhan - totalASN,
          totalKekurangan,
          totalKelebihan,
          sekolahKurang: perSekolah.filter(s => s.selisih > 0).length,
          sekolahLebih:  perSekolah.filter(s => s.selisih < 0).length,
          sekolahCukup:  perSekolah.filter(s => s.selisih === 0).length,
        },
      }}
    />
  )
}
