import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import DistribusiClient from './DistribusiClient'

export const dynamic = 'force-dynamic'

export default async function DistribusiPage() {
  const [periodeList, wilayahList, jabatanMaster, sekolahRows, detailRows] = await Promise.all([
    prisma.periodeLaporan.findMany({
      orderBy: [{ tahunAjaran: 'desc' }, { semester: 'asc' }],
      select: { id: true, nama: true, tahunAjaran: true, semester: true, isAktif: true },
    }),
    prisma.wilayah.findMany({
      orderBy: { nama: 'asc' },
      select: { id: true, nama: true },
    }),
    prisma.guruJabatan.findMany({
      distinct: ['namaJabatan'],
      select: { namaJabatan: true },
      orderBy: { namaJabatan: 'asc' },
    }),
    prisma.$queryRaw<Array<{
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
      LEFT JOIN guru_jabatan gj ON gj."sekolahId" = s.id
      GROUP BY s.id, s.nama, s."jenisSekolah", w.id, w.nama
      ORDER BY w.nama ASC, s.nama ASC
    `),
    prisma.$queryRaw<Array<{
      namaJabatan:    string
      jenjangJabatan: string
      isBK:           boolean
      sekolahId:      string
      namaSekolah:    string
      wilayah:        string
      selisih:        number
    }>>(Prisma.sql`
      SELECT
        gj."namaJabatan"                                                       AS "namaJabatan",
        gj."jenjangJabatan"::text                                              AS "jenjangJabatan",
        BOOL_OR(gj."isBK")                                                     AS "isBK",
        s.id                                                                   AS "sekolahId",
        s.nama                                                                 AS "namaSekolah",
        w.nama                                                                 AS "wilayah",
        COALESCE(SUM(CEIL(gj."kebutuhanGuru") - (gj."jumlahGuruPNS" + gj."jumlahGuruPPPK")), 0)::int AS "selisih"
      FROM guru_jabatan gj
      INNER JOIN sekolah s ON s.id = gj."sekolahId"
      INNER JOIN wilayah w ON w.id = s."wilayahId"
      GROUP BY gj."namaJabatan", gj."jenjangJabatan", s.id, s.nama, w.nama
      HAVING COALESCE(SUM(CEIL(gj."kebutuhanGuru") - (gj."jumlahGuruPNS" + gj."jumlahGuruPPPK")), 0) <> 0
      ORDER BY gj."namaJabatan" ASC, gj."jenjangJabatan" ASC, ABS(COALESCE(SUM(CEIL(gj."kebutuhanGuru") - (gj."jumlahGuruPNS" + gj."jumlahGuruPPPK")), 0)) DESC
    `),
  ])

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

  type SekolahEntry = { sekolahId: string; namaSekolah: string; wilayah: string; nilai: number; selisih: number }
  const map = new Map<string, {
    namaJabatan: string
    jenjangJabatan: string
    isBK: boolean
    totalSurplus: number
    totalDefisit: number
    bisaDipindah: number
    sekolahSurplus: SekolahEntry[]
    sekolahDefisit: SekolahEntry[]
  }>()

  for (const r of detailRows) {
    const key     = `${r.namaJabatan}|||${r.jenjangJabatan}`
    const selisih = Number(r.selisih)
    if (!map.has(key)) {
      map.set(key, {
        namaJabatan: r.namaJabatan,
        jenjangJabatan: r.jenjangJabatan,
        isBK: Boolean(r.isBK),
        totalSurplus: 0,
        totalDefisit: 0,
        bisaDipindah: 0,
        sekolahSurplus: [],
        sekolahDefisit: [],
      })
    }
    const entry = map.get(key)!
    const info: SekolahEntry = {
      sekolahId: r.sekolahId,
      namaSekolah: r.namaSekolah,
      wilayah: r.wilayah,
      nilai: Math.abs(selisih),
      selisih,
    }
    if (selisih > 0) {
      entry.totalDefisit += selisih
      entry.sekolahDefisit.push(info)
    } else if (selisih < 0) {
      entry.totalSurplus += Math.abs(selisih)
      entry.sekolahSurplus.push(info)
    }
  }

  const rekomendasi = Array.from(map.values())
    .map(d => ({ ...d, bisaDipindah: Math.min(d.totalDefisit, d.totalSurplus) }))
    .filter(d => d.sekolahDefisit.length > 0 && d.sekolahSurplus.length > 0)
    .sort((a, b) => b.totalDefisit - a.totalDefisit)

  return (
    <DistribusiClient
      periodeList={periodeList}
      wilayahList={wilayahList}
      jabatanNames={jabatanMaster.map(j => j.namaJabatan)}
      initialData={{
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
      }}
    />
  )
}
