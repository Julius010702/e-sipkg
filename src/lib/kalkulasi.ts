// ============================================================
// KALKULASI KEBUTUHAN GURU - e-SIPKG
// ============================================================

/**
 * Hitung kebutuhan guru mapel (non-BK)
 * Formula: CEIL((jamMengajar × jumlahRombel) / 24)
 */
export function hitungKebutuhanGuruMapel(
  jamMengajarPerMinggu: number,
  jumlahRombel: number
): number {
  if (jamMengajarPerMinggu <= 0 || jumlahRombel <= 0) return 0
  return Math.ceil((jamMengajarPerMinggu * jumlahRombel) / 24)
}

/**
 * Hitung kebutuhan guru BK
 * Formula: CEIL(jumlahSiswa / 150)
 */
export function hitungKebutuhanGuruBK(jumlahSiswa: number): number {
  if (jumlahSiswa <= 0) return 0
  return Math.ceil(jumlahSiswa / 150)
}

/**
 * Hitung total guru tersedia
 */
export function hitungTersedia(pns: number, pppk: number): number {
  return (pns || 0) + (pppk || 0)
}

/**
 * Hitung selisih (+ = kurang, - = lebih, 0 = terpenuhi)
 * Standar baku: selisih = kebutuhan - tersedia
 */
export function hitungSelisih(kebutuhan: number, tersedia: number): number {
  return kebutuhan - tersedia
}

/**
 * Hitung jumlah kekurangan guru (positif jika kebutuhan > tersedia, selain itu 0)
 */
export function hitungKekurangan(selisih: number): number {
  return selisih > 0 ? selisih : 0
}

/**
 * Hitung jumlah kelebihan guru (positif jika tersedia > kebutuhan, selain itu 0)
 */
export function hitungKelebihan(selisih: number): number {
  return selisih < 0 ? Math.abs(selisih) : 0
}

export interface KalkulasiInput {
  isBK: boolean
  jamMengajarPerMinggu: number
  jumlahRombel: number
  jumlahSiswa: number
  jumlahGuruPNS: number
  jumlahGuruPPPK: number
}

export interface KalkulasiResult {
  kebutuhanGuru: number
  tersedia: number
  selisih: number
}

export function hitungKebutuhan(input: KalkulasiInput): KalkulasiResult {
  const kebutuhanGuru = input.isBK
    ? hitungKebutuhanGuruBK(input.jumlahSiswa)
    : hitungKebutuhanGuruMapel(input.jamMengajarPerMinggu, input.jumlahRombel)

  const tersedia = hitungTersedia(
    input.jumlahGuruPNS,
    input.jumlahGuruPPPK
  )

  const selisih = hitungSelisih(kebutuhanGuru, tersedia)

  return { kebutuhanGuru, tersedia, selisih }
}

export function labelStatusGuru(selisih: number): {
  label: string
  status: 'kurang' | 'cukup' | 'lebih'
} {
  if (selisih > 0) return { label: `Kurang ${selisih} guru`, status: 'kurang' }
  if (selisih < 0) return { label: `Lebih ${Math.abs(selisih)} guru`, status: 'lebih' }
  return { label: 'Terpenuhi', status: 'cukup' }
}