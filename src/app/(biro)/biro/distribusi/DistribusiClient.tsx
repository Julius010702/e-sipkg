'use client'

import { useState, useEffect } from 'react'

interface FilterOption {
  id: string
  nama: string
}

interface PeriodeOption {
  id: string
  nama: string
  tahunAjaran: string
  semester: number
  isAktif: boolean
}

interface SekolahEntry {
  sekolahId: string
  namaSekolah: string
  wilayah: string
  nilai: number
  selisih: number
}

interface DistribusiItem {
  namaJabatan: string
  jenjangJabatan: string
  isBK: boolean
  totalSurplus: number
  totalDefisit: number
  bisaDipindah: number
  sekolahSurplus: SekolahEntry[]
  sekolahDefisit: SekolahEntry[]
}

interface SekolahRow {
  id: string
  nama: string
  jenisSekolah: string
  wilayah: { id: string; nama: string }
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
  sekolahKurang: number
  sekolahLebih: number
  sekolahCukup: number
  totalKebutuhan: number
  totalASN: number
  totalKekurangan: number
  totalKelebihan: number
  jabatanRotasi: number
}

interface Props {
  periodeList: PeriodeOption[]
  wilayahList: FilterOption[]
  jabatanNames: string[]
  initialData: {
    rekomendasi: DistribusiItem[]
    perSekolah: SekolahRow[]
    summary: SummaryData
  }
}

const JENJANG_LABEL: Record<string, string> = {
  AHLI_PERTAMA: 'Ahli Pertama',
  AHLI_MUDA:    'Ahli Muda',
  AHLI_MADYA:   'Ahli Madya',
  AHLI_UTAMA:   'Ahli Utama',
}

export default function DistribusiClient({
  periodeList,
  wilayahList,
  jabatanNames,
  initialData,
}: Props) {
  const [periodeId, setPeriodeId]           = useState('')
  const [wilayahId, setWilayahId]           = useState('')
  const [jenisSekolah, setJenisSekolah]     = useState('')
  const [jenjangJabatan, setJenjangJabatan] = useState('')
  const [namaJabatan, setNamaJabatan]       = useState('')

  const [data, setData]       = useState(initialData)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState('')

  const hasFilter = Boolean(periodeId || wilayahId || jenisSekolah || jenjangJabatan || namaJabatan)

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ mode: 'full' })
    if (periodeId)      params.set('periodeId', periodeId)
    if (wilayahId)      params.set('wilayahId', wilayahId)
    if (jenisSekolah)   params.set('jenisSekolah', jenisSekolah)
    if (jenjangJabatan) params.set('jenjangJabatan', jenjangJabatan)
    if (namaJabatan)    params.set('namaJabatan', namaJabatan)

    setLoading(true)
    setError('')
    fetch(`/api/analisis/distribusi?${params.toString()}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async r => {
        const json = await r.json().catch(() => null)
        if (!r.ok || !json?.success) throw new Error(json?.error || 'Gagal memuat data distribusi')
        setData({
          rekomendasi: json.data.rekomendasi ?? [],
          perSekolah:  json.data.perSekolah ?? [],
          summary:     json.data.summary,
        })
      })
      .catch(err => {
        if (err?.name === 'AbortError') return
        setError(err?.message || 'Terjadi kesalahan saat memuat data distribusi')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [periodeId, wilayahId, jenisSekolah, jenjangJabatan, namaJabatan])

  function resetFilters() {
    setPeriodeId('')
    setWilayahId('')
    setJenisSekolah('')
    setJenjangJabatan('')
    setNamaJabatan('')
  }

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div>
        <h2 className="text-lg sm:text-xl font-bold text-gray-900">Dasar Pemerataan Guru</h2>
        <p className="text-sm text-gray-500 mt-0.5">Rekomendasi distribusi guru dari sekolah surplus ke sekolah defisit</p>
      </div>

      {/* Filter Dinamis */}
      <div className="rounded-xl border border-gray-200 bg-white shadow-sm p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Periode</label>
            <select
              value={periodeId}
              onChange={e => setPeriodeId(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400"
            >
              <option value="">Semua Periode</option>
              {periodeList.map(p => (
                <option key={p.id} value={p.id}>{p.nama} ({p.tahunAjaran})</option>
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
            <span>{loading ? 'Memperbarui data…' : `${data.perSekolah.length} sekolah · ${data.rekomendasi.length} jabatan dapat dirotasi`}</span>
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

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-red-200 bg-red-50 px-5 py-4">
          <p className="text-sm font-medium text-red-700">Sekolah Kekurangan</p>
          <p className="text-3xl font-bold text-red-700 mt-1 tabular-nums">{data.summary.sekolahKurang}</p>
          <p className="text-xs text-red-400 mt-1">
            Total kurang: {data.summary.totalKekurangan} guru
          </p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4">
          <p className="text-sm font-medium text-emerald-700">Sekolah Kelebihan</p>
          <p className="text-3xl font-bold text-emerald-700 mt-1 tabular-nums">{data.summary.sekolahLebih}</p>
          <p className="text-xs text-emerald-400 mt-1">
            Total lebih: {data.summary.totalKelebihan} guru
          </p>
        </div>
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-5 py-4">
          <p className="text-sm font-medium text-blue-700">Jabatan Bisa Dirotasi</p>
          <p className="text-3xl font-bold text-blue-700 mt-1 tabular-nums">{data.summary.jabatanRotasi}</p>
          <p className="text-xs text-blue-400 mt-1">Ada sekolah surplus &amp; defisit</p>
        </div>
      </div>

      {/* Tabel Distribusi */}
      <div className={`rounded-xl border border-gray-200 bg-white overflow-hidden transition-opacity ${loading ? 'opacity-60' : ''}`}>
        <div className="px-5 py-3.5 border-b border-gray-100 bg-indigo-900">
          <h3 className="text-sm font-semibold text-white">Tabel Distribusi Format ANJAB &amp; ABK</h3>
          <p className="text-xs text-indigo-300 mt-0.5">Perbandingan kebutuhan vs bezeting ASN untuk dasar pemerataan</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs" style={{ minWidth: '640px' }}>
            <thead>
              <tr>
                <Th rowSpan={2}>No</Th>
                <Th rowSpan={2} left>Nama Sekolah</Th>
                <Th rowSpan={2}>Kebutuhan Guru</Th>
                <Th colSpan={2}>Bezeting ASN</Th>
                <Th rowSpan={2}>Total ASN</Th>
                <Th colSpan={2}>Kebutuhan</Th>
                <Th rowSpan={2}>Rekomendasi</Th>
              </tr>
              <tr>
                <Th>PNS</Th><Th>PPPK</Th><Th>Kurang</Th><Th>Lebih</Th>
              </tr>
            </thead>
            <tbody>
              {data.perSekolah.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-10 text-gray-400">
                    Tidak ada data distribusi untuk filter ini.
                  </td>
                </tr>
              ) : data.perSekolah.map((s, i) => (
                <tr key={s.id} className={
                  s.selisih > 0 ? 'bg-red-50/60'
                  : s.selisih < 0 ? 'bg-emerald-50/60'
                  : i % 2 === 0 ? 'bg-white' : 'bg-gray-50/60'
                }>
                  <Td>{i + 1}</Td>
                  <Td left>
                    <span className="font-medium">{s.nama}</span>
                    <span className="block text-[10px] text-gray-400">{s.jenisSekolah} · {s.wilayah.nama}</span>
                  </Td>
                  <Td bold>{s.kebutuhan}</Td>
                  <Td>{s.pns}</Td>
                  <Td>{s.pppk}</Td>
                  <Td bold>{s.totalASN}</Td>
                  <Td red>{s.selisih > 0 ? s.selisih : ''}</Td>
                  <Td green>{s.selisih < 0 ? Math.abs(s.selisih) : ''}</Td>
                  <Td>
                    {s.selisih > 0
                      ? <span className="rounded-full bg-red-100 text-red-700 px-2 py-0.5 text-[10px] font-medium">Butuh Tambahan</span>
                      : s.selisih < 0
                        ? <span className="rounded-full bg-emerald-100 text-emerald-700 px-2 py-0.5 text-[10px] font-medium">Bisa Dipindah</span>
                        : <span className="text-gray-400 text-[10px]">Seimbang</span>
                    }
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Rekomendasi per Jabatan */}
      {data.rekomendasi.length > 0 && (
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-gray-800">Rekomendasi Rotasi per Jabatan</h3>
          {data.rekomendasi.map(r => (
            <div key={`${r.namaJabatan}-${r.jenjangJabatan}`} className="rounded-xl border border-gray-200 bg-white overflow-hidden">
              <div className="px-5 py-3 bg-gray-50/70 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-gray-800">
                  {r.namaJabatan} ({JENJANG_LABEL[r.jenjangJabatan] ?? r.jenjangJabatan})
                </h4>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  <span className="bg-red-100 text-red-700 px-2 py-1 rounded-full">Defisit: {r.totalDefisit}</span>
                  <span className="bg-emerald-100 text-emerald-700 px-2 py-1 rounded-full">Surplus: {r.totalSurplus}</span>
                  <span className="bg-blue-100 text-blue-700 px-2 py-1 rounded-full font-semibold">
                    Bisa pindah: {r.bisaDipindah}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-gray-100">
                <div className="p-4">
                  <p className="text-[10px] font-bold text-red-600 uppercase tracking-wider mb-2.5">Sekolah Kekurangan</p>
                  {r.sekolahDefisit.slice(0, 5).map((d, i) => (
                    <div key={d.sekolahId + i} className="flex justify-between items-center bg-red-50 px-3 py-2 rounded-lg mb-1.5 text-xs">
                      <div className="min-w-0 flex-1">
                        <span className="font-medium text-gray-800 truncate block">{d.namaSekolah}</span>
                        <span className="text-gray-400 text-[10px]">{d.wilayah}</span>
                      </div>
                      <span className="font-bold text-red-600 ml-2 flex-shrink-0">Kurang {d.nilai}</span>
                    </div>
                  ))}
                </div>
                <div className="p-4">
                  <p className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider mb-2.5">Sekolah Kelebihan</p>
                  {r.sekolahSurplus.slice(0, 5).map((s, i) => (
                    <div key={s.sekolahId + i} className="flex justify-between items-center bg-emerald-50 px-3 py-2 rounded-lg mb-1.5 text-xs">
                      <div className="min-w-0 flex-1">
                        <span className="font-medium text-gray-800 truncate block">{s.namaSekolah}</span>
                        <span className="text-gray-400 text-[10px]">{s.wilayah}</span>
                      </div>
                      <span className="font-bold text-emerald-600 ml-2 flex-shrink-0">Lebih {s.nilai}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function Th({ children, colSpan, rowSpan, left }: {
  children?: React.ReactNode; colSpan?: number; rowSpan?: number; left?: boolean
}) {
  return (
    <th colSpan={colSpan} rowSpan={rowSpan}
      className={`border border-gray-200 bg-gray-100 px-3 py-2 text-xs font-semibold text-gray-600 whitespace-nowrap ${left ? 'text-left' : 'text-center'}`}>
      {children}
    </th>
  )
}

function Td({ children, left, bold, red, green }: {
  children?: React.ReactNode; left?: boolean; bold?: boolean; red?: boolean; green?: boolean
}) {
  return (
    <td className={[
      'border border-gray-200 px-3 py-2.5 text-xs',
      left  ? 'text-left'   : 'text-center',
      bold  ? 'font-semibold text-gray-800' : 'text-gray-600',
      red   ? 'font-semibold text-red-600'      : '',
      green ? 'font-semibold text-emerald-600'  : '',
    ].join(' ')}>{children}</td>
  )
}
