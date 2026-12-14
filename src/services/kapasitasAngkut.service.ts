import prisma from '../lib/prisma';
import { toNumber } from '../lib/format';
import { AppError } from '../middleware/errorHandler';

/**
 * Pengangkutan gudang: kurangi terisiKg secara atomik dengan guard SQL
 * WHERE "terisiKg" >= beratAngkutKg agar tidak pernah negatif / race.
 */
export async function angkutKapasitas(id: number, beratAngkutKgRaw: unknown) {
  const beratAngkutKg =
    typeof beratAngkutKgRaw === 'number'
      ? beratAngkutKgRaw
      : typeof beratAngkutKgRaw === 'string' && beratAngkutKgRaw.trim() !== ''
        ? Number(beratAngkutKgRaw)
        : NaN;
  if (!Number.isFinite(beratAngkutKg) || beratAngkutKg <= 0) {
    throw new AppError(400, 'INVALID_AMOUNT', 'beratAngkutKg harus berupa angka lebih dari 0.');
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.kapasitasBankSampah.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', `Kapasitas gudang dengan ID ${id} tidak ditemukan.`);
    }

    const affected = await tx.$executeRaw`
      UPDATE "KapasitasBankSampah"
      SET "terisiKg" = "terisiKg" - ${beratAngkutKg}::numeric, "updatedAt" = NOW()
      WHERE "id" = ${id} AND "terisiKg" >= ${beratAngkutKg}::numeric
    `;
    if (affected === 0) {
      const current = await tx.kapasitasBankSampah.findUnique({
        where: { id },
        select: { terisiKg: true },
      });
      throw new AppError(
        400,
        'INVALID_AMOUNT',
        `Berat angkut ${beratAngkutKg} kg melebihi terisiKg saat ini (${toNumber(current?.terisiKg)} kg).`
      );
    }

    const updated = await tx.kapasitasBankSampah.findUniqueOrThrow({ where: { id } });
    const kapasitasMaksKg = toNumber(updated.kapasitasMaksKg);
    const terisiKg = toNumber(updated.terisiKg);

    return {
      id: updated.id,
      bankSampahId: updated.bankSampahId,
      jenisSampahId: updated.jenisSampahId,
      kapasitasMaksKg,
      terisiKg,
      sisaKg: Number((kapasitasMaksKg - terisiKg).toFixed(2)),
      updatedAt: updated.updatedAt,
    };
  });
}
