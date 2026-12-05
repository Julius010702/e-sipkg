// app/api/biro/laporan/export/word/route.ts
import { NextRequest, NextResponse } from 'next/server'
import {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  AlignmentType, PageOrientation, BorderStyle, WidthType, ShadingType, VerticalAlign,
  ImageRun,
} from 'docx'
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

  await logActivity(session.id, session.nama, 'Mengunduh laporan kebutuhan guru (Word)')

  const logoPath   = path.join(process.cwd(), 'public', 'logo-ntt.png')
  const logoBuffer = fs.existsSync(logoPath) ? fs.readFileSync(logoPath) : null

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

  const MARGIN = 850
  const colW   = [520, 3800, 720, 2700, 1300, 1000, 1000, 1200, 1050, 1050]

  const border     = { style: BorderStyle.SINGLE, size: 4, color: '4472C4' }
  const borders    = { top: border, bottom: border, left: border, right: border }
  const hdrBorder  = { style: BorderStyle.SINGLE, size: 6, color: '1F3864' }
  const hdrBorders = { top: hdrBorder, bottom: hdrBorder, left: hdrBorder, right: hdrBorder }

  const cell = (txt: string | number, w: number, opts: {
    align?: (typeof AlignmentType)[keyof typeof AlignmentType]
    bold?: boolean; color?: string; fill?: string
  } = {}) => new TableCell({
    borders, width: { size: w, type: WidthType.DXA },
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    shading: opts.fill ? { fill: opts.fill, type: ShadingType.CLEAR } : undefined,
    verticalAlign: VerticalAlign.CENTER,
    children: [new Paragraph({
      alignment: opts.align ?? AlignmentType.CENTER,
      children: [new TextRun({ text: String(txt ?? ''), font: 'Arial', size: 16,
        bold: !!opts.bold, color: opts.color ?? '000000' })],
    })],
  })

  const hdrCell = (txt: string, w: number, rowSpan?: number, colSpan?: number) =>
    new TableCell({
      borders: hdrBorders, width: { size: w, type: WidthType.DXA },
      margins: { top: 80, bottom: 80, left: 100, right: 100 },
      shading: { fill: '1F3864', type: ShadingType.CLEAR },
      ...(rowSpan ? { rowSpan } : {}),
      ...(colSpan ? { columnSpan: colSpan } : {}),
      verticalAlign: VerticalAlign.CENTER,
      children: [new Paragraph({ alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: txt, font: 'Arial', size: 16, bold: true, color: 'FFFFFF' })] })],
    })

  const dataRow = (s: typeof anjabData[0], i: number) => {
    const bg = i % 2 === 0 ? 'FFFFFF' : 'EEF2F8'
    return new TableRow({ children: [
      cell(i + 1,            colW[0], { fill: bg }),
      cell(s.nama,           colW[1], { align: AlignmentType.LEFT, fill: bg }),
      cell(s.jenisSekolah,   colW[2], { fill: bg }),
      cell(s.wilayah,        colW[3], { align: AlignmentType.LEFT, fill: bg }),
      cell(s.kebutuhanGuru,  colW[4], { bold: true, fill: bg }),
      cell(s.pns,            colW[5], { fill: bg }),
      cell(s.pppk,           colW[6], { fill: bg }),
      cell(s.totalASN,       colW[7], { bold: true, fill: bg }),
      cell(s.kurang ?? '',   colW[8], { bold: !!s.kurang, color: s.kurang ? 'CC0000' : '000000', fill: bg }),
      cell(s.lebih ?? '',    colW[9], { bold: !!s.lebih,  color: s.lebih  ? '1E7E34' : '000000', fill: bg }),
    ] })
  }

  const table = new Table({
    width: { size: colW.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: colW,
    rows: [
      new TableRow({ tableHeader: true, children: [
        hdrCell('No', colW[0], 2), hdrCell('Nama Sekolah', colW[1], 2),
        hdrCell('Jenis', colW[2], 2), hdrCell('Kabupaten/Kota', colW[3], 2),
        hdrCell('Kebutuhan\nGuru', colW[4], 2),
        hdrCell('Bezeting ASN', colW[5] + colW[6], undefined, 2),
        hdrCell('Total ASN', colW[7], 2),
        hdrCell('Kebutuhan', colW[8] + colW[9], undefined, 2),
      ] }),
      new TableRow({ tableHeader: true, children: [
        hdrCell('PNS', colW[5]), hdrCell('PPPK', colW[6]),
        hdrCell('Kurang', colW[8]), hdrCell('Lebih', colW[9]),
      ] }),
      ...anjabData.map(dataRow),
      new TableRow({ children: [
        new TableCell({
          borders: hdrBorders, columnSpan: 4,
          width: { size: colW[0] + colW[1] + colW[2] + colW[3], type: WidthType.DXA },
          margins: { top: 80, bottom: 80, left: 100, right: 100 },
          shading: { fill: 'D6E4F0', type: ShadingType.CLEAR }, verticalAlign: VerticalAlign.CENTER,
          children: [new Paragraph({ alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: 'TOTAL KESELURUHAN', font: 'Arial', bold: true, size: 17, color: '1F3864' })] })],
        }),
        cell(totalKebutuhan,   colW[4], { bold: true, fill: 'D6E4F0', color: '1F3864' }),
        cell(totalPNS,         colW[5], { bold: true, fill: 'D6E4F0', color: '1F3864' }),
        cell(totalPPPK,        colW[6], { bold: true, fill: 'D6E4F0', color: '1F3864' }),
        cell(totalASN,         colW[7], { bold: true, fill: 'D6E4F0', color: '1F3864' }),
        cell(totalKurang || '', colW[8], { bold: true, fill: 'D6E4F0', color: 'CC0000' }),
        cell(totalLebih  || '', colW[9], { bold: true, fill: 'D6E4F0', color: '1E7E34' }),
      ] }),
    ],
  })

  const subTitle = `${jenisSekolah ? `Guru ${jenisSekolah}` : 'Guru SMA / SMK / SLB'} — ${wilayahScope ? wilayahScope.nama : 'Provinsi Nusa Tenggara Timur'}`
  const metaLine = `${periodeInfo ? `Periode: ${periodeInfo.nama} (${periodeInfo.tahunAjaran})` : `Tahun Pelajaran ${tahun - 1}/${tahun}`}   |   Dicetak: ${tanggal}`

  const doc = new Document({
    sections: [{
      properties: { page: {
        size: { width: 11906, height: 16838, orientation: PageOrientation.LANDSCAPE },
        margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN },
      } },
      children: [
        ...(logoBuffer ? [new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 60 },
          children: [new ImageRun({
            data: logoBuffer,
            transformation: { width: 70, height: 70 },
            type: 'png',
          })],
        })] : []),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 },
          children: [new TextRun({ text: 'PEMERINTAH PROVINSI NUSA TENGGARA TIMUR',
            font: 'Arial', size: 20, bold: true, color: '1F3864' })] }),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 },
          children: [new TextRun({ text: 'BIRO ORGANISASI',
            font: 'Arial', size: 28, bold: true, color: '1F3864' })] }),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 },
          children: [new TextRun({ text: 'Bagian Kelembagaan dan Analisis Jabatan',
            font: 'Arial', size: 18, color: '595959' })] }),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 40 },
          border: { bottom: { style: BorderStyle.DOUBLE, size: 6, color: '1F3864' } },
          children: [new TextRun({ text: 'Jl. El Tari No. 52, Kota Kupang, NTT  |  Telp. (0380) 821710  |  biroorganisasi@nttprov.go.id',
            font: 'Arial', size: 16, color: '888888' })] }),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 160, after: 40 },
          children: [new TextRun({ text: 'REKAPITULASI ANALISIS JABATAN DAN ANALISIS BEBAN KERJA (ANJAB & ABK)',
            font: 'Arial', size: 22, bold: true, underline: {} })] }),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 40 },
          children: [new TextRun({ text: subTitle, font: 'Arial', size: 20, bold: true })] }),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 },
          children: [new TextRun({ text: metaLine, font: 'Arial', size: 18, italics: true, color: '888888' })] }),
        table,
        new Paragraph({ spacing: { before: 240, after: 60 },
          children: [new TextRun({ text: 'Keterangan:', font: 'Arial', size: 16, bold: true })] }),
        ...[
          '• Guru Mapel: (Jam Wajib Mengajar × Jumlah Rombel) / 24',
          '• Guru BK: Jumlah Peserta Didik / 150',
          '• Selisih = Kebutuhan − Tersedia (Positif = Kekurangan, Negatif = Kelebihan)',
        ].map(t => new Paragraph({ spacing: { after: 0 },
          children: [new TextRun({ text: t, font: 'Arial', size: 16, color: '595959' })] })),
        new Paragraph({ spacing: { before: 400 } }),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 },
          children: [new TextRun({ text: `Kupang, ${tanggal}`, font: 'Arial', size: 18 })] }),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 },
          children: [new TextRun({ text: 'Kepala Biro Organisasi', font: 'Arial', size: 18, bold: true })] }),
        new Paragraph({ spacing: { after: 0 }, children: [new TextRun('')] }),
        new Paragraph({ spacing: { after: 0 }, children: [new TextRun('')] }),
        new Paragraph({ spacing: { after: 0 }, children: [new TextRun('')] }),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 },
          children: [new TextRun({ text: '........................................', font: 'Arial', size: 18, bold: true })] }),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 },
          children: [new TextRun({ text: 'NIP. .......................................', font: 'Arial', size: 18 })] }),
      ],
    }],
  })

  const buf = await Packer.toBuffer(doc)
  const scopeSlug = wilayahScope
    ? wilayahScope.nama.replace(/[^a-zA-Z0-9]+/g, '_')
    : 'NTT'
  const namaFile = `ANJAB_ABK_${scopeSlug}_${tahun}.docx`
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `attachment; filename="${namaFile}"`,
      'Cache-Control': 'no-store',
    },
  })
}
