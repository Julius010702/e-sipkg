'use client'

import { useState } from 'react'

export interface AnjabRow {
  nama: string
  jenisSekolah: string
  wilayah: string
  kebutuhanGuru: number
  pns: number
  pppk: number
  totalASN: number
  kurang: number | null
  lebih: number | null
}

export interface ExportFilterParams {
  periodeId?: string
  wilayahId?: string
  sekolahId?: string
  jenisSekolah?: string
  periodeLabel?: string
  wilayahLabel?: string
}

interface ExportButtonsProps {
  data: AnjabRow[]
  totalKebutuhan: number
  totalPNS: number
  totalPPPK: number
  tanggal: string
  filters?: ExportFilterParams
}

async function fetchImageAsDataUrl(src: string): Promise<string | null> {
  try {
    const res = await fetch(src)
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

export default function ExportButtons({
  data,
  totalKebutuhan,
  totalPNS,
  totalPPPK,
  tanggal,
  filters,
}: ExportButtonsProps) {
  const [loading, setLoading] = useState<string | null>(null)

  const totalASN    = totalPNS + totalPPPK
  // Konsisten dengan tabel & endpoint server: total Kurang/Lebih adalah jumlah per sekolah
  const totalKurang = data.reduce((s, r) => s + (r.kurang ?? 0), 0)
  const totalLebih  = data.reduce((s, r) => s + (r.lebih ?? 0), 0)

  const subTitle = `${filters?.jenisSekolah ? `Guru ${filters.jenisSekolah}` : 'Guru SMA / SMK / SLB'} — ${filters?.wilayahLabel || 'Provinsi Nusa Tenggara Timur'}`
  const metaLine = `${filters?.periodeLabel ? `Periode: ${filters.periodeLabel}` : `Tahun Pelajaran ${new Date().getFullYear() - 1}/${new Date().getFullYear()}`} | Dicetak: ${tanggal}`

  function buildFilterQuery(): string {
    const q = new URLSearchParams()
    if (filters?.periodeId)    q.set('periodeId', filters.periodeId)
    if (filters?.wilayahId)    q.set('wilayahId', filters.wilayahId)
    if (filters?.sekolahId)    q.set('sekolahId', filters.sekolahId)
    if (filters?.jenisSekolah) q.set('jenisSekolah', filters.jenisSekolah)
    return q.toString()
  }

  // ============================================================
  // EXPORT EXCEL — menggunakan endpoint server ExcelJS agar 100%
  // konsisten (styling, format angka, logo, lebar kolom, dan filter)
  // ============================================================
  async function exportExcel() {
    setLoading('excel')
    try {
      const qs = buildFilterQuery()
      const url = `/api/biro/laporan/export/excel${qs ? `?${qs}` : ''}`
      const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' })
      if (!res.ok) {
        const err = await res.json().catch(() => null)
        throw new Error(err?.error || 'Gagal mengunduh file Excel')
      }

      const blob = await res.blob()
      const disp = res.headers.get('Content-Disposition') || ''
      const match = disp.match(/filename="([^"]+)"/)
      const filename = match?.[1] || `Laporan_ANJAB_ABK_${new Date().getFullYear()}.xlsx`

      const blobUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = blobUrl
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(blobUrl)
    } catch (e) {
      console.error(e)
      alert(e instanceof Error ? e.message : 'Gagal export Excel')
    } finally {
      setLoading(null)
    }
  }

  // ============================================================
  // EXPORT PDF — kop resmi + logo + tabel rapi proporsional A4 Landscape
  // ============================================================
  async function exportPDF() {
    setLoading('pdf')
    try {
      const { default: jsPDF } = await import('jspdf')
      const { default: autoTable } = await import('jspdf-autotable')
      type CellHookData = import('jspdf-autotable').CellHookData

      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
      const pageW = doc.internal.pageSize.getWidth()   // 297mm
      const pageH = doc.internal.pageSize.getHeight()  // 210mm
      const centerX = pageW / 2

      // Logo NTT (jika tersedia)
      const logoDataUrl = await fetchImageAsDataUrl('/logo-ntt.png')
      if (logoDataUrl) {
        doc.addImage(logoDataUrl, 'PNG', 16, 8, 17, 17)
      }

      // Header instansi
      doc.setTextColor(31, 56, 100)
      doc.setFontSize(10)
      doc.setFont('helvetica', 'bold')
      doc.text('PEMERINTAH PROVINSI NUSA TENGGARA TIMUR', centerX, 12, { align: 'center' })
      doc.setFontSize(13)
      doc.text('BIRO ORGANISASI', centerX, 17.5, { align: 'center' })
      doc.setTextColor(80, 80, 80)
      doc.setFontSize(8.5)
      doc.setFont('helvetica', 'normal')
      doc.text('Bagian Kelembagaan dan Analisis Jabatan', centerX, 22, { align: 'center' })
      doc.setFontSize(7.5)
      doc.text('Jl. El Tari No. 52, Kota Kupang, NTT  |  Telp. (0380) 821710  |  biroorganisasi@nttprov.go.id', centerX, 25.5, { align: 'center' })

      // Garis kop ganda
      doc.setDrawColor(31, 56, 100)
      doc.setLineWidth(0.7)
      doc.line(14, 28, pageW - 14, 28)
      doc.setLineWidth(0.25)
      doc.line(14, 29.2, pageW - 14, 29.2)

      // Judul laporan
      doc.setTextColor(0, 0, 0)
      doc.setFontSize(10.5)
      doc.setFont('helvetica', 'bold')
      doc.text('REKAPITULASI ANALISIS JABATAN DAN ANALISIS BEBAN KERJA (ANJAB & ABK)', centerX, 35, { align: 'center' })
      doc.setFontSize(9)
      doc.text(subTitle, centerX, 40, { align: 'center' })
      doc.setFontSize(8)
      doc.setFont('helvetica', 'italic')
      doc.setTextColor(90, 90, 90)
      doc.text(metaLine, centerX, 44.5, { align: 'center' })

      const fmtNum = (n: number) => n.toLocaleString('id-ID')
      const tableData = data.map((s, i) => [
        i + 1,
        s.nama,
        s.jenisSekolah,
        s.wilayah,
        fmtNum(s.kebutuhanGuru),
        fmtNum(s.pns),
        fmtNum(s.pppk),
        fmtNum(s.totalASN),
        s.kurang ? fmtNum(s.kurang) : '',
        s.lebih ? fmtNum(s.lebih) : '',
      ])

      tableData.push([
        { content: 'TOTAL KESELURUHAN', colSpan: 4, styles: { halign: 'center', fontStyle: 'bold' } } as any,
        fmtNum(totalKebutuhan),
        fmtNum(totalPNS),
        fmtNum(totalPPPK),
        fmtNum(totalASN),
        totalKurang > 0 ? fmtNum(totalKurang) : '',
        totalLebih > 0 ? fmtNum(totalLebih) : '',
      ])

      // Total printable width: 297 - 28 = 269mm
      autoTable(doc, {
        startY: 48,
        margin: { left: 14, right: 14, bottom: 16 },
        head: [
          [
            { content: 'No', rowSpan: 2 },
            { content: 'Nama Sekolah', rowSpan: 2 },
            { content: 'Jenis', rowSpan: 2 },
            { content: 'Kabupaten/Kota', rowSpan: 2 },
            { content: 'Kebutuhan\nGuru', rowSpan: 2 },
            { content: 'Bezeting ASN', colSpan: 2 },
            { content: 'Total ASN', rowSpan: 2 },
            { content: 'Kebutuhan', colSpan: 2 },
          ],
          ['PNS', 'PPPK', 'Kurang', 'Lebih'],
        ],
        body: tableData,
        theme: 'grid',
        styles: {
          fontSize: 8,
          cellPadding: 2,
          valign: 'middle',
          lineColor: [180, 190, 205],
          lineWidth: 0.2,
          overflow: 'linebreak',
        },
        headStyles: {
          fillColor: [31, 56, 100],
          textColor: 255,
          fontStyle: 'bold',
          halign: 'center',
          valign: 'middle',
          lineColor: [255, 255, 255],
        },
        alternateRowStyles: {
          fillColor: [245, 247, 250],
        },
        columnStyles: {
          0: { halign: 'center', cellWidth: 10 },
          1: { halign: 'left',   cellWidth: 74 },
          2: { halign: 'center', cellWidth: 15 },
          3: { halign: 'left',   cellWidth: 46 },
          4: { halign: 'center', cellWidth: 22, fontStyle: 'bold' },
          5: { halign: 'center', cellWidth: 19 },
          6: { halign: 'center', cellWidth: 19 },
          7: { halign: 'center', cellWidth: 22, fontStyle: 'bold' },
          8: { halign: 'center', cellWidth: 21, fontStyle: 'bold', textColor: [204, 0, 0] },
          9: { halign: 'center', cellWidth: 21, fontStyle: 'bold', textColor: [30, 126, 52] },
        },
        didParseCell: (hookData: CellHookData) => {
          if (hookData.section === 'body' && hookData.row.index === tableData.length - 1) {
            hookData.cell.styles.fillColor = [214, 228, 240]
            hookData.cell.styles.fontStyle = 'bold'
            if (hookData.column.index !== 8 && hookData.column.index !== 9) {
              hookData.cell.styles.textColor = [31, 56, 100]
            }
          }
        },
      })

      let finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable?.finalY || 150
      // Pastikan area Keterangan + TTD tidak terpotong di bawah halaman
      if (finalY + 50 > pageH - 10) {
        doc.addPage()
        finalY = 20
      }

      doc.setTextColor(50, 50, 50)
      doc.setFontSize(8.5)
      doc.setFont('helvetica', 'bold')
      doc.text('Keterangan:', 14, finalY + 10)
      doc.setFont('helvetica', 'normal')
      doc.text('• Guru Mapel: (Jam Wajib Mengajar × Jumlah Rombel) / 24', 14, finalY + 15)
      doc.text('• Guru BK: Jumlah Peserta Didik / 150', 14, finalY + 19.5)
      doc.text('• Selisih = Kebutuhan − Tersedia (Positif = Kekurangan, Negatif = Kelebihan)', 14, finalY + 24)

      const ttdX = pageW - 60
      doc.setFontSize(8.5)
      doc.text(`Kupang, ${tanggal}`, ttdX, finalY + 10, { align: 'center' })
      doc.setFont('helvetica', 'bold')
      doc.text('Kepala Biro Organisasi', ttdX, finalY + 15, { align: 'center' })
      doc.setFont('helvetica', 'normal')
      doc.text('Provinsi Nusa Tenggara Timur', ttdX, finalY + 19.5, { align: 'center' })
      doc.text('........................................', ttdX, finalY + 38, { align: 'center' })
      doc.text('NIP. ...................................', ttdX, finalY + 42.5, { align: 'center' })

      const slug = filters?.wilayahLabel
        ? filters.wilayahLabel.replace(/[^a-zA-Z0-9]+/g, '_')
        : 'NTT'
      doc.save(`Laporan_ANJAB_ABK_${slug}_${new Date().getFullYear()}.pdf`)
    } catch (e) {
      console.error(e)
      alert('Gagal export PDF')
    } finally {
      setLoading(null)
    }
  }

  // ============================================================
  // EXPORT WORD — versi kop surat resmi (logo + warna navy)
  // Dipertahankan dan diselaraskan dengan filter aktif
  // ============================================================
  async function exportWord() {
    setLoading('word')
    try {
      const {
        Document, Packer, Paragraph, Table, TableRow, TableCell,
        TextRun, AlignmentType, WidthType, BorderStyle, ShadingType,
        VerticalAlign, ImageRun, PageOrientation,
      } = await import('docx')
      const fileSaverModule = await import('file-saver')
      const saveAs =
        (fileSaverModule as any).saveAs ||
        (fileSaverModule as any).default?.saveAs ||
        (fileSaverModule as any).default

      let logoBuffer: ArrayBuffer | null = null
      try {
        const logoResp = await fetch('/logo-ntt.png')
        if (logoResp.ok) logoBuffer = await logoResp.arrayBuffer()
      } catch {
        // kalau logo gagal diambil, dokumen tetap dibuat tanpa logo
      }

      const NAVY   = '1F3864'
      const NAVY_L = 'D6E4F0'
      const BORDER_COLOR = '9DB4CE'

      const border  = { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR }
      const borders = { top: border, bottom: border, left: border, right: border }
      const hdrBorder  = { style: BorderStyle.SINGLE, size: 6, color: NAVY }
      const hdrBorders = { top: hdrBorder, bottom: hdrBorder, left: hdrBorder, right: hdrBorder }

      const colW = [500, 3400, 900, 2400, 1500, 1000, 1000, 1200, 1100, 1100]

      const cell = (
        text: string | number,
        w: number,
        opts: { align?: any; bold?: boolean; color?: string; fill?: string } = {}
      ) => new TableCell({
        borders,
        width: { size: w, type: WidthType.DXA },
        margins: { top: 60, bottom: 60, left: 100, right: 100 },
        shading: opts.fill ? { fill: opts.fill, type: ShadingType.CLEAR } : undefined,
        verticalAlign: VerticalAlign.CENTER,
        children: [new Paragraph({
          alignment: opts.align ?? AlignmentType.CENTER,
          children: [new TextRun({
            text: String(text ?? ''), size: 16,
            bold: !!opts.bold, color: opts.color ?? '1A1A1A',
          })],
        })],
      })

      const hdrCell = (text: string, w: number, rowSpan?: number, colSpan?: number) => new TableCell({
        borders: hdrBorders,
        width: { size: w, type: WidthType.DXA },
        margins: { top: 70, bottom: 70, left: 100, right: 100 },
        shading: { fill: NAVY, type: ShadingType.CLEAR },
        ...(rowSpan ? { rowSpan } : {}),
        ...(colSpan ? { columnSpan: colSpan } : {}),
        verticalAlign: VerticalAlign.CENTER,
        children: [new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [new TextRun({ text, size: 16, bold: true, color: 'FFFFFF' })],
        })],
      })

      const headerRow1 = new TableRow({ tableHeader: true, children: [
        hdrCell('No', colW[0], 2),
        hdrCell('Nama Sekolah', colW[1], 2),
        hdrCell('Jenis', colW[2], 2),
        hdrCell('Kabupaten/Kota', colW[3], 2),
        hdrCell('Kebutuhan\nGuru', colW[4], 2),
        hdrCell('Bezeting ASN', colW[5] + colW[6], undefined, 2),
        hdrCell('Total ASN', colW[7], 2),
        hdrCell('Kebutuhan', colW[8] + colW[9], undefined, 2),
      ] })
      const headerRow2 = new TableRow({ tableHeader: true, children: [
        hdrCell('PNS', colW[5]), hdrCell('PPPK', colW[6]),
        hdrCell('Kurang', colW[8]), hdrCell('Lebih', colW[9]),
      ] })

      const dataRows = data.map((s, i) => {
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
          cell(s.kurang ?? '',   colW[8], { bold: !!s.kurang, color: s.kurang ? 'CC0000' : '1A1A1A', fill: bg }),
          cell(s.lebih ?? '',    colW[9], { bold: !!s.lebih,  color: s.lebih  ? '1E7E34' : '1A1A1A', fill: bg }),
        ] })
      })

      const totalRow = new TableRow({ children: [
        new TableCell({
          borders: hdrBorders, columnSpan: 4,
          width: { size: colW[0] + colW[1] + colW[2] + colW[3], type: WidthType.DXA },
          margins: { top: 80, bottom: 80, left: 100, right: 100 },
          shading: { fill: NAVY_L, type: ShadingType.CLEAR },
          verticalAlign: VerticalAlign.CENTER,
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: 'TOTAL KESELURUHAN', bold: true, size: 17, color: NAVY })],
          })],
        }),
        cell(totalKebutuhan, colW[4], { bold: true, fill: NAVY_L, color: NAVY }),
        cell(totalPNS,       colW[5], { bold: true, fill: NAVY_L, color: NAVY }),
        cell(totalPPPK,      colW[6], { bold: true, fill: NAVY_L, color: NAVY }),
        cell(totalASN,       colW[7], { bold: true, fill: NAVY_L, color: NAVY }),
        cell(totalKurang || '', colW[8], { bold: true, fill: NAVY_L, color: 'CC0000' }),
        cell(totalLebih  || '', colW[9], { bold: true, fill: NAVY_L, color: '1E7E34' }),
      ] })

      const table = new Table({
        width: { size: colW.reduce((a, b) => a + b, 0), type: WidthType.DXA },
        columnWidths: colW,
        rows: [headerRow1, headerRow2, ...dataRows, totalRow],
      })

      const tahun = new Date().getFullYear()

      const doc = new Document({
        sections: [{
          properties: { page: {
            size: { width: 11906, height: 16838, orientation: PageOrientation.LANDSCAPE },
            margin: { top: 850, right: 850, bottom: 850, left: 850 },
          } },
          children: [
            ...(logoBuffer ? [new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 60 },
              children: [new ImageRun({
                data: logoBuffer,
                transformation: { width: 70, height: 70 },
                type: 'png',
              } as any)],
            })] : []),
            new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 },
              children: [new TextRun({ text: 'PEMERINTAH PROVINSI NUSA TENGGARA TIMUR', size: 20, bold: true, color: NAVY })] }),
            new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 },
              children: [new TextRun({ text: 'BIRO ORGANISASI', size: 28, bold: true, color: NAVY })] }),
            new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 },
              children: [new TextRun({ text: 'Bagian Kelembagaan dan Analisis Jabatan', size: 18, color: '595959' })] }),
            new Paragraph({
              alignment: AlignmentType.CENTER, spacing: { after: 40 },
              border: { bottom: { style: BorderStyle.DOUBLE, size: 6, color: NAVY } },
              children: [new TextRun({
                text: 'Jl. El Tari No. 52, Kota Kupang, NTT  |  Telp. (0380) 821710  |  biroorganisasi@nttprov.go.id',
                size: 16, color: '888888',
              })],
            }),
            new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 160, after: 40 },
              children: [new TextRun({
                text: 'REKAPITULASI ANALISIS JABATAN DAN ANALISIS BEBAN KERJA (ANJAB & ABK)',
                size: 22, bold: true, underline: {},
              })] }),
            new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 40 },
              children: [new TextRun({ text: subTitle, size: 20, bold: true })] }),
            new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 },
              children: [new TextRun({ text: metaLine, size: 18, italics: true, color: '888888' })] }),

            table,

            new Paragraph({ spacing: { before: 240, after: 60 },
              children: [new TextRun({ text: 'Keterangan:', size: 16, bold: true })] }),
            new Paragraph({ spacing: { after: 0 },
              children: [new TextRun({ text: '• Guru Mapel: (Jam Wajib Mengajar × Jumlah Rombel) / 24', size: 16, color: '595959' })] }),
            new Paragraph({ spacing: { after: 0 },
              children: [new TextRun({ text: '• Guru BK: Jumlah Peserta Didik / 150', size: 16, color: '595959' })] }),
            new Paragraph({ spacing: { after: 0 },
              children: [new TextRun({ text: '• Selisih = Kebutuhan − Tersedia (Positif = Kekurangan, Negatif = Kelebihan)', size: 16, color: '595959' })] }),

            new Paragraph({ spacing: { before: 400 } }),
            new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 },
              children: [new TextRun({ text: `Kupang, ${tanggal}`, size: 18 })] }),
            new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 },
              children: [new TextRun({ text: 'Kepala Biro Organisasi', size: 18, bold: true })] }),
            new Paragraph({ spacing: { after: 0 }, children: [new TextRun('')] }),
            new Paragraph({ spacing: { after: 0 }, children: [new TextRun('')] }),
            new Paragraph({ spacing: { after: 0 }, children: [new TextRun('')] }),
            new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 },
              children: [new TextRun({ text: '........................................', size: 18, bold: true })] }),
            new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0 },
              children: [new TextRun({ text: 'NIP. .......................................', size: 18 })] }),
          ],
        }],
      })

      const buffer = await Packer.toBlob(doc)
      const slug = filters?.wilayahLabel
        ? filters.wilayahLabel.replace(/[^a-zA-Z0-9]+/g, '_')
        : 'NTT'
      saveAs(buffer, `Laporan_ANJAB_ABK_${slug}_${tahun}.docx`)
    } catch (e) {
      console.error(e)
      alert('Gagal export Word')
    } finally {
      setLoading(null)
    }
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      {/* Excel */}
      <button
        onClick={exportExcel}
        disabled={loading !== null}
        className="flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white text-sm font-medium px-3 py-2 rounded-lg transition-colors disabled:opacity-50"
      >
        {loading === 'excel' ? (
          <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
          </svg>
        ) : (
          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
            <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6zm-1 1.5L18.5 9H13V3.5zM8 17l2-3 2 3H8zm0-6l2 3 2-3H8z"/>
          </svg>
        )}
        Export Excel
      </button>

      {/* PDF */}
      <button
        onClick={exportPDF}
        disabled={loading !== null}
        className="flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium px-3 py-2 rounded-lg transition-colors disabled:opacity-50"
      >
        {loading === 'pdf' ? (
          <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
          </svg>
        ) : (
          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
            <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6zM13 3.5L18.5 9H13V3.5zM9 13h1v3H9v-3zm2-1h1v4h-1v-4zm2 2h1v2h-1v-2z"/>
          </svg>
        )}
        Export PDF
      </button>

      {/* Word */}
      <button
        onClick={exportWord}
        disabled={loading !== null}
        className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-3 py-2 rounded-lg transition-colors disabled:opacity-50"
      >
        {loading === 'word' ? (
          <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
          </svg>
        ) : (
          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
            <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6zM13 3.5L18.5 9H13V3.5zM7 15l1.5-5 1.5 3 1.5-3 1.5 5h-1l-1-3.2-1 3.2H7z"/>
          </svg>
        )}
        Export Word
      </button>
    </div>
  )
}
