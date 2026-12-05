// app/api/sekolah/me/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getSessionFromRequest } from '@/lib/auth'
import { hitungKebutuhan } from '@/lib/kalkulasi'

export async function GET(req: NextRequest) {
  const session = await getSessionFromRequest(req)
  if (!session || session.role !== 'SEKOLAH' || !session.sekolahId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const data = await prisma.sekolah.findUnique({
    where: { id: session.sekolahId },
    include: {
      wilayah: true,
      guruJabatan: true,
    },
  })

  if (!data) {
    return NextResponse.json({ error: 'Sekolah tidak ditemukan' }, { status: 404 })
  }

  return NextResponse.json({ data })
}

export async function PUT(req: NextRequest) {
  const session = await getSessionFromRequest(req)
  if (!session || session.role !== 'SEKOLAH' || !session.sekolahId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await req.json()
  const {
    nama, jenisSekolah, npsn, alamat, namaWilayah,
    jumlahSiswa, jumlahRombel, kepalaSekolah, nipKepala,
    fotoSekolah, fotoKepala,
  } = body

  const wilayah = await prisma.wilayah.findFirst({ where: { nama: namaWilayah } })
  if (!wilayah) {
    return NextResponse.json({ error: 'Kabupaten/Kota tidak ditemukan' }, { status: 400 })
  }

  const siswaVal  = Math.max(0, Math.round(Number(jumlahSiswa) || 0))
  const rombelVal = Math.max(0, Math.round(Number(jumlahRombel) || 0))

  // Update profil sekolah + sinkronkan perhitungan Guru BK (siswa / 150) dalam transaksi
  const updated = await prisma.$transaction(async (tx) => {
    const sek = await tx.sekolah.update({
      where: { id: session.sekolahId! },
      data: {
        nama,
        jenisSekolah,
        npsn,
        alamat,
        wilayahId: wilayah.id,
        jumlahSiswa: siswaVal,
        jumlahRombel: rombelVal,
        kepalaSekolah,
        nipKepala,
        fotoSekolah,
        fotoKepala,
      },
    })

    const bkRows = await tx.guruJabatan.findMany({
      where: { sekolahId: session.sekolahId!, isBK: true },
    })
    for (const bk of bkRows) {
      const kalk = hitungKebutuhan({
        isBK: true,
        jamMengajarPerMinggu: bk.jamMengajarPerMinggu,
        jumlahRombel: bk.jumlahRombel,
        jumlahSiswa: siswaVal,
        jumlahGuruPNS: bk.jumlahGuruPNS,
        jumlahGuruPPPK: bk.jumlahGuruPPPK,
      })
      await tx.guruJabatan.update({
        where: { id: bk.id },
        data: kalk,
      })
    }

    return sek
  })

  return NextResponse.json({ data: updated })
}

// ── PATCH /api/sekolah/me ───────────────────────────────────
// Update ringan jumlahSiswa + sinkronkan kalkulasi Guru BK
export async function PATCH(req: NextRequest) {
  const session = await getSessionFromRequest(req)
  if (!session || session.role !== 'SEKOLAH' || !session.sekolahId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await req.json()
  if (body.jumlahSiswa === undefined) {
    return NextResponse.json({ error: 'Tidak ada data untuk diperbarui' }, { status: 400 })
  }

  const n = Number(body.jumlahSiswa)
  if (!Number.isFinite(n) || n < 0) {
    return NextResponse.json({ error: 'Jumlah siswa tidak valid' }, { status: 400 })
  }
  const siswaVal = Math.round(n)

  const updated = await prisma.$transaction(async (tx) => {
    const sek = await tx.sekolah.update({
      where: { id: session.sekolahId! },
      data: { jumlahSiswa: siswaVal },
    })

    const bkRows = await tx.guruJabatan.findMany({
      where: { sekolahId: session.sekolahId!, isBK: true },
    })
    for (const bk of bkRows) {
      const kalk = hitungKebutuhan({
        isBK: true,
        jamMengajarPerMinggu: bk.jamMengajarPerMinggu,
        jumlahRombel: bk.jumlahRombel,
        jumlahSiswa: siswaVal,
        jumlahGuruPNS: bk.jumlahGuruPNS,
        jumlahGuruPPPK: bk.jumlahGuruPPPK,
      })
      await tx.guruJabatan.update({
        where: { id: bk.id },
        data: kalk,
      })
    }

    return sek
  })

  return NextResponse.json({ data: updated })
}
