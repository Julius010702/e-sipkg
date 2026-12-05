import { prisma } from '@/lib/prisma'
import LaporanClient from './LaporanClient'

export const dynamic = 'force-dynamic'

interface Props {
  searchParams?: {
    periodeId?: string
    wilayahId?: string
    sekolahId?: string
    jenisSekolah?: string
  }
}

export default async function BiroLaporanPage({ searchParams }: Props) {
  const [rawList, wilayahList, periodeList] = await Promise.all([
    prisma.sekolah.findMany({
      include: { wilayah: true, guruJabatan: true },
      orderBy: [{ wilayah: { nama: 'asc' } }, { nama: 'asc' }],
    }),
    prisma.wilayah.findMany({ orderBy: { nama: 'asc' }, select: { id: true, nama: true } }),
    prisma.periodeLaporan.findMany({
      orderBy: [{ tahunAjaran: 'desc' }, { semester: 'asc' }],
      select: { id: true, nama: true, tahunAjaran: true, semester: true, isAktif: true },
    }),
  ])

  const sekolahList = rawList.map(s => {
    const kebutuhan = s.guruJabatan.reduce((sum, g) => sum + Math.ceil(g.kebutuhanGuru), 0)
    const pns       = s.guruJabatan.reduce((sum, g) => sum + g.jumlahGuruPNS, 0)
    const pppk      = s.guruJabatan.reduce((sum, g) => sum + g.jumlahGuruPPPK, 0)
    const totalASN  = pns + pppk
    const selisih   = kebutuhan - totalASN
    return {
      id:            s.id,
      nama:          s.nama,
      jenisSekolah:  s.jenisSekolah as string,
      jumlahSiswa:   s.jumlahSiswa,
      jumlahRombel:  s.jumlahRombel,
      kepalaSekolah: s.kepalaSekolah,
      nipKepala:     s.nipKepala,
      wilayah:       { id: s.wilayah.id, nama: s.wilayah.nama },
      guruJabatan:   s.guruJabatan.map(g => ({
        periodeId:            g.periodeId,
        jumlahGuruPNS:        g.jumlahGuruPNS,
        jumlahGuruPPPK:       g.jumlahGuruPPPK,
        kebutuhanGuru:        g.kebutuhanGuru,
        namaJabatan:          g.namaJabatan,
        isBK:                 g.isBK,
        jenjangJabatan:       g.jenjangJabatan as string,
        jamMengajarPerMinggu: g.jamMengajarPerMinggu,
        jumlahRombel:         g.jumlahRombel,
      })),
      kebutuhan,
      pns,
      pppk,
      totalASN,
      selisih,
    }
  })

  const now     = new Date()
  const tanggal = now.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })

  return (
    <LaporanClient
      sekolahList={sekolahList}
      wilayahList={wilayahList}
      periodeList={periodeList}
      tanggal={tanggal}
      initialFilters={{
        periodeId:    searchParams?.periodeId || '',
        wilayahId:    searchParams?.wilayahId || '',
        sekolahId:    searchParams?.sekolahId || '',
        jenisSekolah: searchParams?.jenisSekolah || '',
      }}
    />
  )
}
