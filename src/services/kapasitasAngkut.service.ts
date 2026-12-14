import prisma, { sqlSchema } from '../lib/prisma';
import { toNumber } from '../lib/format';
import { AppError } from '../middleware/errorHandler';
import { parsePositiveNumber } from '../lib/request';

export async function angkutKapasitas(id: number, beratAngkutKgRaw: unknown) {
  const beratAngkutKg = parsePositiveNumber(beratAngkutKgRaw, 'beratAngkutKg', 'INVALID_AMOUNT');

  return prisma.$transaction(async (tx) => {
    const existing = await tx.kapasitasBankSampah.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', `Kapasitas gudang dengan ID ${id} tidak ditemukan.`);
    }

    const affected = await tx.$executeRaw`
      UPDATE ${sqlSchema}."KapasitasBankSampah"
      SET "terisiKg" = "terisiKg" - ${beratAngkutKg}::numeric, "updatedAt" = NOW()
      WHERE "id" = ${id} AND "terisiKg" - "reservasiKg" >= ${beratAngkutKg}::numeric
    `;
    if (affected === 0) {
      throw new AppError(400, 'INVALID_AMOUNT', 'Berat angkut melebihi stok fisik yang tersedia.');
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
      reservasiKg: toNumber(updated.reservasiKg),
      sisaKg: Number((kapasitasMaksKg - terisiKg).toFixed(2)),
      updatedAt: updated.updatedAt,
    };
  });
}
