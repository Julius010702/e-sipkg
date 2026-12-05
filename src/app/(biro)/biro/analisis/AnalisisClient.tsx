'use client'

import { useState, useEffect, useMemo } from 'react'
import Link from 'next/link'
import GrafikKebutuhan from '@/components/biro/GrafikKebutuhan'

interface FilterOption {
  id: string
  nama: string
}

interface SekolahOption {
  id: string
  nama: string
  jenisSekolah: string
  wilayahId: string
}

interface PeriodeOption {
  id: string
  nama: string
  tahunAjaran: string
  semester: number
  isAktif: boolean
}

interface JabatanRekapRow {
  namaJabatan: string
  jenjangJabatan: string
  isBK: boolean
  jumlahSekolah: number
  totalKebutuhan: number
  totalTersedia: number
  totalPNS: number
  totalPPPK: number
  totalASN: number
  totalSelisih: number
  totalKekurangan: number
  totalKelebihan: number
}

interface SekolahRekapRow {
  id: string
  nama: string
  jenisSekolah: string
  statusData: string
  wilayah: { id: string; nama: string }
  jumlahJabatan: number
  kebutuhan: number
  pns: number
  pppk: number
  totalASN: number
  selisih: number
  kurang: number
  lebih: number
}

interface SummaryData {
  totalSekolah: number
  totalJabatan: number
  totalKebutuhan: number
  totalPNS: number
  totalPPPK: number
  totalASN: number
  totalSelisih: number
  totalKekurangan: number
  totalKelebihan: number
  sekolahKurang: number
  sekolahLebih: number
  sekolahCukup: number
}

interface Props {
  periodeList: PeriodeOption[]
  wilayahList: FilterOption[]
  sekolahList: SekolahOption[]
  jabatanNames: string[]
  initialData: {
    perJabatan: JabatanRekapRow[]
    perSekolah: SekolahRekapRow[]
    summary: SummaryData
  }
}

const JENJANG_LABEL: Record<string, string> = {
  AHLI_PERTAMA: 'Ahli Pertama',
  AHLI_MUDA:    'Ahli Muda',
  AHLI_MADYA:   'Ahli Madya',
  AHLI_UTAMA:   'Ahli Utama',
}

export default function AnalisisClient({
  periodeList,
  wilayahList,
  sekolahList,
  jabatanNames,
  initialData,
}: Props) {
  const [periodeId, setPeriodeId]           = useState('')
  const [wilayahId, setWilayahId]           = useState('')
  const [jenisSekolah, setJenisSekolah]     = useState('')
  const [sekolahId, setSekolahId]           = useState('')
  const [jenjangJabatan, setJenjangJabatan] = useState('')
  const [namaJabatan, setNamaJabatan]       = useState('')

  const [data, setData]       = useState(initialData)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState('')

  const hasFilter = Boolean(periodeId || wilayahId || jenisSekolah || sekolahId || jenjangJabatan || namaJabatan)

  const filteredSekolahOptions = useMemo(() => {
    return sekolahList.filter(s => {
      if (wilayahId && s.wilayahId !== wilayahId) return false
      if (jenisSekolah && s.jenisSekolah !== jenisSekolah) return false
      return true
    })
  }, [sekolahList, wilayahId, jenisSekolah])

  useEffect(() => {
    if (sekolahId && !filteredSekolahOptions.some(s => s.id === sekolahId)) {
      setSekolahId('')
    }
  }, [filteredSekolahOptions, sekolahId])

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ mode: 'full' })
    if (periodeId)      params.set('periodeId', periodeId)
    if (wilayahId)      params.set('wilayahId', wilayahId)
    if (jenisSekolah)   params.set('jenisSekolah', jenisSekolah)
    if (sekolahId)      params.set('sekolahId', sekolahId)
    if (jenjangJabatan) params.set('jenjangJabatan', jenjangJabatan)
    if (namaJabatan)    params.set('namaJabatan', namaJabatan)

    setLoading(true)
    setError('')
    fetch(`/api/analisis/rekap?${params.toString()}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async r => {
        const json = await r.json().catch(() => null)
        if (!r.ok || !json?.success) throw new Error(json?.error || 'Gagal memuat data analisis')
        setData({
          perJabatan: json.data.perJabatan ?? [],
          perSekolah: json.data.perSekolah ?? [],
          summary:    json.data.summary,
        })
      })
      .catch(err => {
        if (err?.name === 'AbortError') return
        setError(err?.message || 'Terjadi kesalahan saat memuat data')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [periodeId, wilayahId, jenisSekolah, sekolahId, jenjangJabatan, namaJabatan])

  const anjabList   = data.perSekolah
  const jabatanList = useMemo(
    () => [...data.perJabatan].sort((a, b) => b.totalSelisih - a.totalSelisih),
    [data.perJabatan]
  )

  // Standar selisih: selisih = kebutuhan - tersedia (+ = kurang, - = lebih)
  const kekurangan = useMemo(
    () => anjabList.filter(s => s.selisih > 0).sort((a, b) => b.selisih - a.selisih),
    [anjabList]
  )
  const kelebihan = useMemo(
    () => anjabList.filter(s => s.selisih < 0).sort((a, b) => a.selisih - b.selisih),
    [anjabList]
  )

  const laporanHref = useMemo(() => {
    const q = new URLSearchParams()
    if (periodeId)    q.set('periodeId', periodeId)
    if (wilayahId)    q.set('wilayahId', wilayahId)
    if (jenisSekolah) q.set('jenisSekolah', jenisSekolah)
    if (sekolahId)    q.set('sekolahId', sekolahId)
    const qs = q.toString()
    return qs ? `/biro/laporan?${qs}` : '/biro/laporan'
  }, [periodeId, wilayahId, jenisSekolah, sekolahId])

  function resetFilters() {
    setPeriodeId('')
    setWilayahId('')
    setJenisSekolah('')
    setSekolahId('')
    setJenjangJabatan('')
    setNamaJabatan('')
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-gray-900">
            Analisis Kebutuhan Guru (ANJAB &amp; ABK)
          </h2>
          <p className="text-sm text-gray-500">
            Rekap kebutuhan guru berdasarkan format ANJAB &amp; ABK resmi
          </p>
        </div>
        <Link
          href={laporanHref}
          className="text-xs text-blue-600 bg-blue-100 px-3 py-1.5 rounded-lg hover:bg-blue-200 font-medium"
        >
          🖨️ Cetak / Export Laporan
        </Link>
      </div>

      {/* Filter Dinamis */}
      <div className="rounded-xl border border-gray-200 bg-white shadow-sm p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Periode</label>
            <select
              value={periodeId}
              onChange={e => setPeriodeId(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400"
            >
              <option value="">Semua Periode</option>
              {periodeList.map(p => (
                <option key={p.id} value={p.id}>
                  {p.nama} ({p.tahunAjaran})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Wilayah</label>
            <select
              value={wilayahId}
              onChange={e => setWilayahId(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400"
            >
              <option value="">Semua Wilayah</option>
              {wilayahList.map(w => (
                <option key={w.id} value={w.id}>{w.nama}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Jenis Sekolah</label>
            <select
              value={jenisSekolah}
              onChange={e => setJenisSekolah(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400"
            >
              <option value="">Semua Jenis</option>
              <option value="SMA">SMA</option>
              <option value="SMK">SMK</option>
              <option value="SLB">SLB</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Sekolah</label>
            <select
              value={sekolahId}
              onChange={e => setSekolahId(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400"
            >
              <option value="">Semua Sekolah</option>
              {filteredSekolahOptions.map(s => (
                <option key={s.id} value={s.id}>{s.nama}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Jenjang Jabatan</label>
            <select
              value={jenjangJabatan}
              onChange={e => setJenjangJabatan(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400"
            >
              <option value="">Semua Jenjang</option>
              {Object.entries(JENJANG_LABEL).map(([val, lbl]) => (
                <option key={val} value={val}>{lbl}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Jabatan / Mapel</label>
            <select
              value={namaJabatan}
              onChange={e => setNamaJabatan(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400"
            >
              <option value="">Semua Jabatan</option>
              {jabatanNames.map(j => (
                <option key={j} value={j}>{j}</option>
              ))}
            </select>
          </div>
        </div>
        {hasFilter && (
          <div className="mt-3 flex items-center justify-between text-xs text-gray-500">
            <span>{loading ? 'Memperbarui data…' : `Menampilkan ${anjabList.length} sekolah · ${jabatanList.length} jabatan`}</span>
            <button
              type="button"
              onClick={resetFilters}
              className="rounded-lg border border-gray-200 px-3 py-1 font-medium text-gray-700 hover:bg-gray-50"
            >
              Reset Filter
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Kartu Ringkasan Statistik */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-gray-200 bg-white px-4 py-3.5">
          <p className="text-xs text-gray-500">Total Kebutuhan</p>
          <p className="mt-1 text-2xl font-bold text-gray-900 tabular-nums">{data.summary.totalKebutuhan}</p>
          <p className="text-[11px] text-gray-400">{data.summary.totalSekolah} sekolah</p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white px-4 py-3.5">
          <p className="text-xs text-gray-500">Total ASN Tersedia</p>
          <p className="mt-1 text-2xl font-bold text-blue-700 tabular-nums">{data.summary.totalASN}</p>
          <p className="text-[11px] text-gray-400">PNS {data.summary.totalPNS} · PPPK {data.summary.totalPPPK}</p>
        </div>
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3.5">
          <p className="text-xs text-red-700 font-medium">Total Kekurangan</p>
          <p className="mt-1 text-2xl font-bold text-red-700 tabular-nums">{data.summary.totalKekurangan}</p>
          <p className="text-[11px] text-red-500">{data.summary.sekolahKurang} sekolah kurang</p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5">
          <p className="text-xs text-emerald-700 font-medium">Total Kelebihan</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">{data.summary.totalKelebihan}</p>
          <p className="text-[11px] text-emerald-600">{data.summary.sekolahLebih} sekolah lebih</p>
        </div>
      </div>

      {/* Grafik Dinamis Kebutuhan vs Tersedia */}
      <GrafikKebutuhan
        data={jabatanList.map(j => ({
          namaJabatan:    j.namaJabatan,
          totalKebutuhan: j.totalKebutuhan,
          totalTersedia:  j.totalASN,
          totalSelisih:   j.totalSelisih,
        }))}
        title="Grafik Kebutuhan vs Tersedia per Jabatan"
      />

      {/* Tabel ANJAB Semua Sekolah */}
      <div className={`rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden transition-opacity ${loading ? 'opacity-60' : ''}`}>
        <div className="px-5 py-4 border-b border-gray-200 bg-blue-50 flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-blue-900">
              Tabel ANJAB &amp; ABK — Semua Sekolah
            </h3>
            <p className="text-xs text-blue-600 mt-0.5">
              {anjabList.length} sekolah · Format resmi Biro Organisasi
            </p>
          </div>
          <Link href={laporanHref}
            className="text-xs text-blue-600 bg-blue-100 px-3 py-1.5 rounded-lg hover:bg-blue-200">
            🖨️ Cetak Laporan
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr className="bg-gray-100">
                <th rowSpan={2} className="border border-gray-400 px-3 py-2 text-center font-bold">No</th>
                <th rowSpan={2} className="border border-gray-400 px-3 py-2 text-center font-bold">NAMA SEKOLAH</th>
                <th rowSpan={2} className="border border-gray-400 px-3 py-2 text-center font-bold">Jenis Sekolah</th>
                <th rowSpan={2} className="border border-gray-400 px-3 py-2 text-center font-bold">Kabupaten/Kota</th>
                <th rowSpan={2} className="border border-gray-400 px-3 py-2 text-center font-bold">Kebutuhan</th>
                <th colSpan={2} className="border border-gray-400 px-3 py-2 text-center font-bold">Bezeting ASN</th>
                <th rowSpan={2} className="border border-gray-400 px-3 py-2 text-center font-bold">Total ASN</th>
                <th colSpan={2} className="border border-gray-400 px-3 py-2 text-center font-bold">Kebutuhan</th>
                <th rowSpan={2} className="border border-gray-400 px-3 py-2 text-center font-bold">Status</th>
                <th rowSpan={2} className="border border-gray-400 px-3 py-2 text-center font-bold">Aksi</th>
              </tr>
              <tr className="bg-gray-100">
                <th className="border border-gray-400 px-3 py-1.5 text-center font-bold">PNS</th>
                <th className="border border-gray-400 px-3 py-1.5 text-center font-bold">PPPK</th>
                <th className="border border-gray-400 px-3 py-1.5 text-center font-bold">Kurang</th>
                <th className="border border-gray-400 px-3 py-1.5 text-center font-bold">Lebih</th>
              </tr>
            </thead>
            <tbody>
              {anjabList.length === 0 ? (
                <tr>
                  <td colSpan={12} className="text-center py-10 text-gray-400">
                    Tidak ada data yang cocok dengan filter.
                  </td>
                </tr>
              ) : anjabList.map((s, i) => (
                <tr key={s.id} className={i % 2 === 0 ? 'bg-white hover:bg-gray-50' : 'bg-gray-50 hover:bg-gray-100'}>
                  <td className="border border-gray-300 px-3 py-2 text-center text-xs">{i + 1}</td>
                  <td className="border border-gray-300 px-3 py-2 font-medium text-sm">{s.nama}</td>
                  <td className="border border-gray-300 px-3 py-2 text-center text-xs">{s.jenisSekolah}</td>
                  <td className="border border-gray-300 px-3 py-2 text-xs">{s.wilayah.nama}</td>
                  <td className="border border-gray-300 px-3 py-2 text-center font-semibold">{s.kebutuhan}</td>
                  <td className="border border-gray-300 px-3 py-2 text-center">{s.pns}</td>
                  <td className="border border-gray-300 px-3 py-2 text-center">{s.pppk}</td>
                  <td className="border border-gray-300 px-3 py-2 text-center font-semibold">{s.totalASN}</td>
                  <td className="border border-gray-300 px-3 py-2 text-center font-bold text-red-600">
                    {s.selisih > 0 ? s.selisih : ''}
                  </td>
                  <td className="border border-gray-300 px-3 py-2 text-center font-bold text-green-600">
                    {s.selisih < 0 ? Math.abs(s.selisih) : ''}
                  </td>
                  <td className="border border-gray-300 px-3 py-2 text-center">
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                      s.statusData === 'DISETUJUI' ? 'bg-green-100 text-green-700' :
                      s.statusData === 'DIKIRIM'   ? 'bg-blue-100 text-blue-700'   :
                      s.statusData === 'DITOLAK'   ? 'bg-red-100 text-red-700'     :
                      'bg-gray-100 text-gray-600'
                    }`}>
                      {s.statusData}
                    </span>
                  </td>
                  <td className="border border-gray-300 px-3 py-2 text-center">
                    <Link href={`/biro/sekolah/${s.id}`} className="text-xs text-blue-600 hover:underline">
                      Detail
                    </Link>
                  </td>
                </tr>
              ))}
              {anjabList.length > 0 && (
                <tr className="bg-gray-200 font-bold">
                  <td className="border border-gray-500 px-3 py-2 text-center" colSpan={4}>TOTAL</td>
                  <td className="border border-gray-500 px-3 py-2 text-center">{data.summary.totalKebutuhan}</td>
                  <td className="border border-gray-500 px-3 py-2 text-center">{data.summary.totalPNS}</td>
                  <td className="border border-gray-500 px-3 py-2 text-center">{data.summary.totalPPPK}</td>
                  <td className="border border-gray-500 px-3 py-2 text-center">{data.summary.totalASN}</td>
                  <td className="border border-gray-500 px-3 py-2 text-center text-red-700">
                    {data.summary.totalKekurangan > 0 ? data.summary.totalKekurangan : ''}
                  </td>
                  <td className="border border-gray-500 px-3 py-2 text-center text-green-700">
                    {data.summary.totalKelebihan > 0 ? data.summary.totalKelebihan : ''}
                  </td>
                  <td className="border border-gray-500 px-3 py-2" colSpan={2}></td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Rekap per Jabatan */}
      <div className={`rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden transition-opacity ${loading ? 'opacity-60' : ''}`}>
        <div className="px-5 py-4 border-b border-gray-200">
          <h3 className="font-semibold text-gray-800">Rekap Kebutuhan per Mata Pelajaran / Jabatan</h3>
          <p className="text-xs text-gray-400 mt-0.5">Dikelompokkan berdasarkan nama jabatan dan jenjang fungsional</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr className="bg-gray-100">
                <th className="border border-gray-400 px-3 py-2 text-center font-bold">No</th>
                <th className="border border-gray-400 px-3 py-2 text-left font-bold">Nama Jabatan Guru</th>
                <th className="border border-gray-400 px-3 py-2 text-center font-bold">Jenjang Jabatan</th>
                <th className="border border-gray-400 px-3 py-2 text-center font-bold">Sekolah</th>
                <th className="border border-gray-400 px-3 py-2 text-center font-bold">Kebutuhan</th>
                <th className="border border-gray-400 px-3 py-2 text-center font-bold">PNS</th>
                <th className="border border-gray-400 px-3 py-2 text-center font-bold">PPPK</th>
                <th className="border border-gray-400 px-3 py-2 text-center font-bold">Total ASN</th>
                <th className="border border-gray-400 px-3 py-2 text-center font-bold">Kurang</th>
                <th className="border border-gray-400 px-3 py-2 text-center font-bold">Lebih</th>
              </tr>
            </thead>
            <tbody>
              {jabatanList.length === 0 ? (
                <tr>
                  <td colSpan={10} className="text-center py-10 text-gray-400">
                    Tidak ada rekap jabatan yang cocok dengan filter.
                  </td>
                </tr>
              ) : jabatanList.map((j, i) => (
                <tr key={`${j.namaJabatan}-${j.jenjangJabatan}-${i}`}
                  className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                  <td className="border border-gray-300 px-3 py-2 text-center text-xs">{i + 1}</td>
                  <td className="border border-gray-300 px-3 py-2 font-medium">
                    {j.namaJabatan}
                    {j.isBK && <span className="ml-1 text-xs text-blue-500">(BK)</span>}
                  </td>
                  <td className="border border-gray-300 px-3 py-2 text-center">
                    <span className="text-xs bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full">
                      {JENJANG_LABEL[j.jenjangJabatan] ?? j.jenjangJabatan}
                    </span>
                  </td>
                  <td className="border border-gray-300 px-3 py-2 text-center">{j.jumlahSekolah}</td>
                  <td className="border border-gray-300 px-3 py-2 text-center font-semibold">{j.totalKebutuhan}</td>
                  <td className="border border-gray-300 px-3 py-2 text-center">{j.totalPNS}</td>
                  <td className="border border-gray-300 px-3 py-2 text-center">{j.totalPPPK}</td>
                  <td className="border border-gray-300 px-3 py-2 text-center font-semibold">{j.totalASN}</td>
                  <td className="border border-gray-300 px-3 py-2 text-center font-bold text-red-600">
                    {j.totalSelisih > 0 ? j.totalSelisih : ''}
                  </td>
                  <td className="border border-gray-300 px-3 py-2 text-center font-bold text-green-600">
                    {j.totalSelisih < 0 ? Math.abs(j.totalSelisih) : ''}
                  </td>
                </tr>
              ))}
              {jabatanList.length > 0 && (
                <tr className="bg-gray-200 font-bold border-t-2 border-gray-400">
                  <td className="border border-gray-400 px-3 py-2 text-center" colSpan={4}>TOTAL</td>
                  <td className="border border-gray-400 px-3 py-2 text-center">
                    {jabatanList.reduce((s, j) => s + j.totalKebutuhan, 0)}
                  </td>
                  <td className="border border-gray-400 px-3 py-2 text-center">
                    {jabatanList.reduce((s, j) => s + j.totalPNS, 0)}
                  </td>
                  <td className="border border-gray-400 px-3 py-2 text-center">
                    {jabatanList.reduce((s, j) => s + j.totalPPPK, 0)}
                  </td>
                  <td className="border border-gray-400 px-3 py-2 text-center">
                    {jabatanList.reduce((s, j) => s + j.totalASN, 0)}
                  </td>
                  <td className="border border-gray-400 px-3 py-2 text-center text-red-700">
                    {(() => { const t = jabatanList.reduce((s, j) => s + (j.totalSelisih > 0 ? j.totalSelisih : 0), 0); return t > 0 ? t : '' })()}
                  </td>
                  <td className="border border-gray-400 px-3 py-2 text-center text-green-700">
                    {(() => { const t = jabatanList.reduce((s, j) => s + (j.totalSelisih < 0 ? Math.abs(j.totalSelisih) : 0), 0); return t > 0 ? t : '' })()}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Summary Kekurangan & Kelebihan */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-red-200 bg-red-50 shadow-sm p-5">
          <p className="font-semibold text-red-800 mb-3">
            🔴 {kekurangan.length} Sekolah Kekurangan Guru
          </p>
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {kekurangan.length === 0 ? (
              <p className="text-sm text-red-400">Tidak ada sekolah kekurangan guru</p>
            ) : kekurangan.map((s, i) => (
              <div key={s.id} className="flex justify-between items-center text-sm">
                <span className="text-gray-700 truncate flex-1">{i + 1}. {s.nama}</span>
                <span className="font-bold text-red-600 ml-2 flex-shrink-0">{s.selisih}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-green-200 bg-green-50 shadow-sm p-5">
          <p className="font-semibold text-green-800 mb-3">
            🟢 {kelebihan.length} Sekolah Kelebihan Guru
          </p>
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {kelebihan.length === 0 ? (
              <p className="text-sm text-green-400">Tidak ada sekolah kelebihan guru</p>
            ) : kelebihan.map((s, i) => (
              <div key={s.id} className="flex justify-between items-center text-sm">
                <span className="text-gray-700 truncate flex-1">{i + 1}. {s.nama}</span>
                <span className="font-bold text-green-600 ml-2 flex-shrink-0">{Math.abs(s.selisih)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
