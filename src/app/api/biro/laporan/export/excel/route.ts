// app/api/biro/laporan/export/excel/route.ts
import { NextRequest, NextResponse } from 'next/server'
import ExcelJS from 'exceljs'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import fs from 'fs'
import path from 'path'
import { getSessionFromRequest } from '@/lib/auth'
import { logActivity } from '@/lib/activity-log'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const VALID_JENIS   = ['SMA', 'SMK', 'SLB'] as const
const VALID_JENJANG = ['AHLI_PERTAMA', 'AHLI_MUDA', 'AHLI_MADYA', 'AHLI_UTAMA'] as const

export async function GET(req: NextRequest) {
  const session = await getSessionFromRequest(req)
  if (!session || !['ADMIN', 'BIRO', 'WILAYAH'].includes(session.role)) {
    return NextResponse.json({ error: 'Tidak diizinkan' }, { status: 401 })
  }

  const { searchParams } = new URL(req.url)
  const periodeId      = searchParams.get('periodeId') || null
  const requestedWil   = searchParams.get('wilayahId') || null
  const sekolahId      = searchParams.get('sekolahId') || null
  const jenisRaw       = searchParams.get('jenisSekolah') || null
  const jenjangRaw     = searchParams.get('jenjangJabatan') || null
  const namaJabatan    = searchParams.get('namaJabatan')?.trim() || null

  const jenisSekolah   = jenisRaw && (VALID_JENIS as readonly string[]).includes(jenisRaw) ? jenisRaw : null
  const jenjangJabatan = jenjangRaw && (VALID_JENJANG as readonly string[]).includes(jenjangRaw) ? jenjangRaw : null

  // Akun WILAYAH selalu dibatasi hanya ke wilayah kewenangannya
  const effectiveWilayahId = session.role === 'WILAYAH'
    ? (session.wilayahId ?? '__NONE__')
    : requestedWil

  const [wilayahScope, periodeInfo] = await Promise.all([
    effectiveWilayahId && effectiveWilayahId !== '__NONE__'
      ? prisma.wilayah.findUnique({ where: { id: effectiveWilayahId }, select: { id: true, nama: true } })
      : Promise.resolve(null),
    periodeId
      ? prisma.periodeLaporan.findUnique({ where: { id: periodeId }, select: { nama: true, tahunAjaran: true } })
      : Promise.resolve(null),
  ])

  await logActivity(session.id, session.nama, 'Mengunduh laporan kebutuhan guru (Excel)')

  const logoPath   = path.join(process.cwd(), 'public', 'logo-ntt.png')
  const logoBase64 = fs.existsSync(logoPath)
    ? fs.readFileSync(logoPath).toString('base64')
    : null

  const sekolahConds: Prisma.Sql[] = [Prisma.sql`1 = 1`]
  if (effectiveWilayahId) sekolahConds.push(Prisma.sql`s."wilayahId" = ${effectiveWilayahId}`)
  if (sekolahId)          sekolahConds.push(Prisma.sql`s.id = ${sekolahId}`)
  if (jenisSekolah)       sekolahConds.push(Prisma.sql`s."jenisSekolah"::text = ${jenisSekolah}`)
  const sekolahWhereSql = Prisma.join(sekolahConds, ' AND ')

  const gjJoinConds: Prisma.Sql[] = [Prisma.sql`gj."sekolahId" = s.id`]
  if (periodeId)      gjJoinConds.push(Prisma.sql`gj."periodeId" = ${periodeId}`)
  if (jenjangJabatan) gjJoinConds.push(Prisma.sql`gj."jenjangJabatan"::text = ${jenjangJabatan}`)
  if (namaJabatan)    gjJoinConds.push(Prisma.sql`gj."namaJabatan" ILIKE ${`%${namaJabatan}%`}`)
  const gjJoinSql = Prisma.join(gjJoinConds, ' AND ')

  const hasGjFilter = Boolean(periodeId || jenjangJabatan || namaJabatan)

  const sekolahRows = await prisma.$queryRaw<Array<{
    nama:         string
    jenisSekolah: string
    wilayahNama:  string
    kebutuhan:    number
    pns:          bigint
    pppk:         bigint
    totalASN:     bigint
  }>>(Prisma.sql`
    SELECT
      s.nama                                                     AS "nama",
      s."jenisSekolah"::text                                     AS "jenisSekolah",
      w.nama                                                     AS "wilayahNama",
      COALESCE(SUM(CEIL(gj."kebutuhanGuru")), 0)::int            AS "kebutuhan",
      COALESCE(SUM(gj."jumlahGuruPNS"), 0)                       AS "pns",
      COALESCE(SUM(gj."jumlahGuruPPPK"), 0)                      AS "pppk",
      COALESCE(SUM(gj."jumlahGuruPNS" + gj."jumlahGuruPPPK"), 0) AS "totalASN"
    FROM sekolah s
    INNER JOIN wilayah w ON w.id = s."wilayahId"
    LEFT JOIN guru_jabatan gj ON ${gjJoinSql}
    WHERE ${sekolahWhereSql}
    GROUP BY s.id, s.nama, s."jenisSekolah", w.nama
    ${hasGjFilter ? Prisma.sql`HAVING COUNT(gj.id) > 0` : Prisma.empty}
    ORDER BY w.nama ASC, s.nama ASC
  `)

  // Standar selisih: selisih = kebutuhan - totalASN (+ = kurang, - = lebih)
  const anjabData = sekolahRows.map(s => {
    const kebutuhanGuru = Number(s.kebutuhan)
    const pns           = Number(s.pns)
    const pppk          = Number(s.pppk)
    const totalASN      = Number(s.totalASN)
    const selisih       = kebutuhanGuru - totalASN
    return {
      nama: s.nama,
      jenisSekolah: s.jenisSekolah,
      wilayah: s.wilayahNama,
      kebutuhanGuru,
      pns,
      pppk,
      totalASN,
      kurang: selisih > 0 ? selisih : null,
      lebih:  selisih < 0 ? Math.abs(selisih) : null,
    }
  })

  const totalKebutuhan = anjabData.reduce((s, r) => s + r.kebutuhanGuru, 0)
  const totalPNS       = anjabData.reduce((s, r) => s + r.pns, 0)
  const totalPPPK      = anjabData.reduce((s, r) => s + r.pppk, 0)
  const totalASN       = totalPNS + totalPPPK
  const totalKurang    = anjabData.reduce((s, r) => s + (r.kurang ?? 0), 0)
  const totalLebih     = anjabData.reduce((s, r) => s + (r.lebih ?? 0), 0)

  const now     = new Date()
  const tanggal = now.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })
  const tahun   = now.getFullYear()

  const wb = new ExcelJS.Workbook()
  wb.creator = 'Biro Organisasi Setda Provinsi NTT'

  const ws = wb.addWorksheet('ANJAB & ABK', {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })

  ws.columns = [
    { key: 'no',        width: 6  },
    { key: 'nama',      width: 38 },
    { key: 'jenis',     width: 10 },
    { key: 'wilayah',   width: 24 },
    { key: 'kebutuhan', width: 15 },
    { key: 'pns',       width: 11 },
    { key: 'pppk',      width: 11 },
    { key: 'totalasn',  width: 13 },
    { key: 'kurang',    width: 11 },
    { key: 'lebih',     width: 11 },
  ]

  ws.getRow(1).height = 28
  ws.getRow(2).height = 28

  if (logoBase64) {
    const logoId = wb.addImage({ base64: logoBase64, extension: 'png' })
    ws.addImage(logoId, {
      tl: { col: 4.5, row: 0 },
      ext: { width: 58, height: 58 },
      editAs: 'oneCell',
    })
  }

  const kopLines = [
    { txt: 'PEMERINTAH PROVINSI NUSA TENGGARA TIMUR',
      font: { name: 'Arial', bold: true, size: 10, color: { argb: 'FF1F3864' } }, h: 16 },
    { txt: 'BIRO ORGANISASI',
      font: { name: 'Arial', bold: true, size: 14, color: { argb: 'FF1F3864' } }, h: 22 },
    { txt: 'Bagian Kelembagaan dan Analisis Jabatan',
      font: { name: 'Arial', size: 9, color: { argb: 'FF595959' } }, h: 15 },
    { txt: 'Jl. El Tari No. 52, Kota Kupang, NTT  |  Telp. (0380) 821710  |  biroorganisasi@nttprov.go.id',
      font: { name: 'Arial', size: 8, color: { argb: 'FF888888' } }, h: 14 },
  ]
  kopLines.forEach(({ txt, font, h }, i) => {
    const rowNum = i + 3
    ws.mergeCells(rowNum, 1, rowNum, 10)
    const r = ws.getRow(rowNum)
    r.getCell(1).value     = txt
    r.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' }
    r.getCell(1).font      = font
    r.height = h
  })
  ws.getRow(6).eachCell((c: ExcelJS.Cell) => {
    c.border = { bottom: { style: 'medium', color: { argb: 'FF1F3864' } } }
  })

  const subParts: string[] = [
    jenisSekolah ? `Guru ${jenisSekolah}` : 'Guru SMA / SMK / SLB',
    wilayahScope ? wilayahScope.nama : 'Provinsi Nusa Tenggara Timur',
  ]
  if (namaJabatan) subParts.push(`Jabatan: ${namaJabatan}`)

  const metaParts: string[] = [
    periodeInfo ? `Periode: ${periodeInfo.nama} (${periodeInfo.tahunAjaran})` : `Tahun Pelajaran ${tahun - 1}/${tahun}`,
    `Dicetak: ${tanggal}`,
  ]

  ws.mergeCells(7, 1, 7, 10)
  ws.getCell('A7').value = 'REKAPITULASI ANALISIS JABATAN DAN ANALISIS BEBAN KERJA (ANJAB & ABK)'
  ws.getCell('A7').alignment = { horizontal: 'center', vertical: 'middle' }
  ws.getCell('A7').font = { name: 'Arial', bold: true, size: 12, underline: true }
  ws.getRow(7).height = 20

  ws.mergeCells(8, 1, 8, 10)
  ws.getCell('A8').value = subParts.join(' — ')
  ws.getCell('A8').alignment = { horizontal: 'center', vertical: 'middle' }
  ws.getCell('A8').font = { name: 'Arial', bold: true, size: 10 }

  ws.mergeCells(9, 1, 9, 10)
  ws.getCell('A9').value = metaParts.join('   |   ')
  ws.getCell('A9').alignment = { horizontal: 'center', vertical: 'middle' }
  ws.getCell('A9').font = { name: 'Arial', italic: true, size: 9, color: { argb: 'FF595959' } }

  const hdrFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3864' } } as ExcelJS.Fill
  const hdrFont = { name: 'Arial', bold: true, color: { argb: 'FFFFFFFF' }, size: 9 }
  const hdrBorder = {
    top: { style: 'thin' as const, color: { argb: 'FFFFFFFF' } },
    bottom: { style: 'thin' as const, color: { argb: 'FFFFFFFF' } },
    left: { style: 'thin' as const, color: { argb: 'FFFFFFFF' } },
    right: { style: 'thin' as const, color: { argb: 'FFFFFFFF' } },
  }
  const center = { horizontal: 'center' as const, vertical: 'middle' as const, wrapText: true }

  const row10 = ws.getRow(10); row10.height = 26
  ws.mergeCells('A10:A11'); ws.mergeCells('B10:B11'); ws.mergeCells('C10:C11')
  ws.mergeCells('D10:D11'); ws.mergeCells('E10:E11'); ws.mergeCells('H10:H11')
  ws.mergeCells('F10:G10'); ws.mergeCells('I10:J10')
  ;[
    ['A10', 'No'], ['B10', 'Nama Sekolah'], ['C10', 'Jenis'], ['D10', 'Kabupaten/Kota'],
    ['E10', 'Kebutuhan Guru'], ['F10', 'Bezeting ASN'], ['H10', 'Total ASN'], ['I10', 'Kebutuhan'],
  ].forEach(([addr, txt]) => { ws.getCell(addr).value = txt })
  row10.eachCell((c: ExcelJS.Cell) => { c.fill = hdrFill; c.font = hdrFont; c.border = hdrBorder; c.alignment = center })

  const row11 = ws.getRow(11); row11.height = 18
  ;[['F11', 'PNS'], ['G11', 'PPPK'], ['I11', 'Kurang'], ['J11', 'Lebih']].forEach(([addr, txt]) => {
    ws.getCell(addr).value = txt
  })
  row11.eachCell((c: ExcelJS.Cell) => { c.fill = hdrFill; c.font = hdrFont; c.border = hdrBorder; c.alignment = center })

  const dataBorder = {
    top: { style: 'thin' as const, color: { argb: 'FFCCCCCC' } },
    bottom: { style: 'thin' as const, color: { argb: 'FFCCCCCC' } },
    left: { style: 'thin' as const, color: { argb: 'FFCCCCCC' } },
    right: { style: 'thin' as const, color: { argb: 'FFCCCCCC' } },
  }
  const dataFont = { name: 'Arial', size: 9 }

  anjabData.forEach((s, i) => {
    const rowNum = 12 + i
    const row    = ws.getRow(rowNum)
    row.height   = 19
    const rowData = [
      i + 1, s.nama, s.jenisSekolah, s.wilayah,
      s.kebutuhanGuru, s.pns, s.pppk, s.totalASN, s.kurang ?? '', s.lebih ?? '',
    ]
    rowData.forEach((val, ci) => {
      const cell = row.getCell(ci + 1)
      cell.value  = val
      cell.font   = dataFont
      cell.border = dataBorder
      if (ci === 1 || ci === 3) {
        cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }
      } else {
        cell.alignment = { horizontal: 'center', vertical: 'middle' }
      }
      if (ci >= 4 && typeof val === 'number') {
        cell.numFmt = '#,##0'
      }
      if (i % 2 !== 0) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F7FA' } } as ExcelJS.Fill
      }
    })
    if (s.kurang) row.getCell(9).font = { ...dataFont, bold: true, color: { argb: 'FFCC0000' } }
    if (s.lebih)  row.getCell(10).font = { ...dataFont, bold: true, color: { argb: 'FF1E7E34' } }
  })

  const totalRowNum = 12 + anjabData.length
  const tr = ws.getRow(totalRowNum); tr.height = 22
  const totalFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD6E4F0' } } as ExcelJS.Fill
  const totalBorder = {
    top: { style: 'medium' as const, color: { argb: 'FF1F3864' } },
    bottom: { style: 'medium' as const, color: { argb: 'FF1F3864' } },
    left: { style: 'thin' as const, color: { argb: 'FF1F3864' } },
    right: { style: 'thin' as const, color: { argb: 'FF1F3864' } },
  }
  ws.mergeCells(totalRowNum, 1, totalRowNum, 4)
  tr.getCell(1).value = 'TOTAL KESELURUHAN'
  tr.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' }
  ;[totalKebutuhan, totalPNS, totalPPPK, totalASN, totalKurang || '', totalLebih || ''].forEach((v, i) => {
    const c = tr.getCell(5 + i)
    c.value = v
    c.alignment = { horizontal: 'center', vertical: 'middle' }
    if (typeof v === 'number') c.numFmt = '#,##0'
  })
  tr.eachCell((c: ExcelJS.Cell) => {
    c.fill = totalFill
    c.font = { name: 'Arial', bold: true, size: 9, color: { argb: 'FF1F3864' } }
    c.border = totalBorder
  })
  tr.getCell(9).font  = { name: 'Arial', bold: true, size: 9, color: { argb: 'FFCC0000' } }
  tr.getCell(10).font = { name: 'Arial', bold: true, size: 9, color: { argb: 'FF1E7E34' } }

  const ketRow = 14 + anjabData.length
  ;[
    'Keterangan:',
    '• Guru Mapel: (Jam Wajib Mengajar × Jumlah Rombel) / 24',
    '• Guru BK: Jumlah Peserta Didik / 150',
    '• Selisih = Kebutuhan − Tersedia (Positif = Kekurangan, Negatif = Kelebihan, Nol = Terpenuhi)',
  ].forEach((txt, i) => {
    const r = ws.getRow(ketRow + i)
    ws.mergeCells(ketRow + i, 1, ketRow + i, 10)
    r.getCell(1).value = txt
    r.getCell(1).font = { name: 'Arial', size: 8, bold: txt === 'Keterangan:', color: { argb: 'FF333333' } }
  })

  const buffer = await wb.xlsx.writeBuffer()
  const scopeSlug = wilayahScope
    ? wilayahScope.nama.replace(/[^a-zA-Z0-9]+/g, '_')
    : 'NTT'
  const namaFile = `ANJAB_ABK_${scopeSlug}_${tahun}.xlsx`
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${namaFile}"`,
      'Cache-Control': 'no-store',
    },
  })
}
