import { NextRequest } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { getSessionFromRequest } from '@/lib/auth'
import { apiResponse, apiError } from '@/lib/utils'

const updatePeriodeSchema = z.object({
  nama:         z.string().min(2).optional(),
  tahunAjaran:  z.string().min(4).optional(),
  semester:     z.coerce.number().int().min(1).max(2).optional(),
  tanggalMulai: z.coerce.date().optional(),
  tanggalAkhir: z.coerce.date().optional(),
  isAktif:      z.boolean().optional(),
})

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSessionFromRequest(req)
  if (!session || !['ADMIN', 'BIRO'].includes(session.role)) return apiError('Forbidden', 403)

  try {
    const body = await req.json()
    const parsed = updatePeriodeSchema.safeParse(body)
    if (!parsed.success) {
      return apiError(parsed.error.errors[0].message)
    }
    if (Object.keys(parsed.data).length === 0) {
      return apiError('Tidak ada data yang diperbarui')
    }

    const data = await prisma.$transaction(async (tx) => {
      if (parsed.data.isAktif) {
        await tx.periodeLaporan.updateMany({ data: { isAktif: false } })
      }
      return tx.periodeLaporan.update({
        where: { id: params.id },
        data: parsed.data,
      })
    })
    return apiResponse(data)
  } catch (e: unknown) {
    if ((e as { code?: string }).code === 'P2025') return apiError('Periode tidak ditemukan', 404)
    console.error('[PUT /api/periode/[id]]', e)
    return apiError('Gagal menyimpan perubahan', 500)
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSessionFromRequest(req)
  if (!session || !['ADMIN', 'BIRO'].includes(session.role)) return apiError('Forbidden', 403)

  try {
    await prisma.periodeLaporan.delete({ where: { id: params.id } })
    return apiResponse({ deleted: true })
  } catch (e: unknown) {
    if ((e as { code?: string }).code === 'P2025') return apiError('Periode tidak ditemukan', 404)
    if ((e as { code?: string }).code === 'P2003' || (e as { code?: string }).code === 'P2014') {
      return apiError('Periode ini masih terkait data sekolah/guru yang sudah ada, tidak bisa dihapus.')
    }
    console.error('[DELETE /api/periode/[id]]', e)
    return apiError('Gagal menghapus periode', 500)
  }
}
