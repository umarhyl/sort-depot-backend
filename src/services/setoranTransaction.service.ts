import { Prisma, StatusSetoran } from '@prisma/client';
import prisma from '../lib/prisma';
import { toNumber } from '../lib/format';
import { AktorRole } from '../lib/request';
import { AppError } from '../middleware/errorHandler';
import { getSetoranById } from './setoran.service';

interface KapasitasItemKurang {
  jenisSampahId: number;
  namaJenis: string;
  dimintaKg: number;
  sisaKg: number;
}

function requireAlasan(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new AppError(400, 'VALIDATION_ERROR', 'alasan wajib diisi.');
  }
  return value.trim();
}

interface SetoranUntukAksi {
  id: number;
  status: StatusSetoran;
  bankSampahId: number;
  wargaId: number;
  totalPoin: number;
  bankSampah: { id: number; nama: string; aktif: boolean };
}

interface SetoranUntukAksiWithDetail extends SetoranUntukAksi {
  detailSetoran: Array<{
    jenisSampahId: number;
    beratKg: Prisma.Decimal;
    jenisSampah: { nama: string };
  }>;
}

async function loadSetoranUntukAksi(
  tx: Prisma.TransactionClient,
  id: number,
  includeDetail: boolean
): Promise<SetoranUntukAksi | SetoranUntukAksiWithDetail> {
  await tx.$queryRaw`SELECT id FROM "Setoran" WHERE id = ${id} FOR UPDATE`;
  const baseSelect = {
    id: true,
    status: true,
    bankSampahId: true,
    wargaId: true,
    totalPoin: true,
    bankSampah: { select: { id: true, nama: true, aktif: true } },
  } as const;

  const setoran = includeDetail
    ? await tx.setoran.findUnique({
        where: { id },
        select: {
          ...baseSelect,
          detailSetoran: {
            orderBy: { jenisSampahId: 'asc' as const },
            select: {
              jenisSampahId: true,
              beratKg: true,
              jenisSampah: { select: { nama: true } },
            },
          },
        },
      })
    : await tx.setoran.findUnique({
        where: { id },
        select: baseSelect,
      });

  if (!setoran) {
    throw new AppError(404, 'NOT_FOUND', `Setoran dengan ID ${id} tidak ditemukan.`);
  }
  return setoran;
}

/**
 * Update kapasitas atomik ala conditional SQL:
 * UPDATE "KapasitasBankSampah" SET "terisiKg" = "terisiKg" + berat
 * WHERE bankSampahId = ... AND jenisSampahId = ... AND "terisiKg" + berat <= "kapasitasMaksKg"
 * Mengembalikan jumlah baris yang ter-update (0 = kapasitas tidak cukup / baris hilang).
 */
async function tambahTerisiKgAtomic(
  tx: Prisma.TransactionClient,
  bankSampahId: number,
  jenisSampahId: number,
  beratKg: number
): Promise<number> {
  const result = await tx.$executeRaw`
    UPDATE "KapasitasBankSampah"
    SET "terisiKg" = "terisiKg" + ${beratKg}::numeric,
        "reservasiKg" = "reservasiKg" + ${beratKg}::numeric, "updatedAt" = NOW()
    WHERE "bankSampahId" = ${bankSampahId}
      AND "jenisSampahId" = ${jenisSampahId}
      AND ("terisiKg" + ${beratKg}::numeric) <= "kapasitasMaksKg"
  `;
  return result;
}

async function kurangTerisiKgAtomic(
  tx: Prisma.TransactionClient,
  bankSampahId: number,
  jenisSampahId: number,
  beratKg: number
): Promise<number> {
  const result = await tx.$executeRaw`
    UPDATE "KapasitasBankSampah"
    SET "terisiKg" = "terisiKg" - ${beratKg}::numeric,
        "reservasiKg" = "reservasiKg" - ${beratKg}::numeric, "updatedAt" = NOW()
    WHERE "bankSampahId" = ${bankSampahId}
      AND "jenisSampahId" = ${jenisSampahId}
  `;
  return result;
}

/** DIAJUKAN -> DISETUJUI: cek kapasitas per item secara atomik, rollback penuh jika ada yang kurang. */
export async function approveSetoran(id: number, aktor: AktorRole) {
  return prisma.$transaction(async (tx) => {
    const loaded = await loadSetoranUntukAksi(tx, id, true);
    if (!('detailSetoran' in loaded)) {
      throw new AppError(500, 'INTERNAL_SERVER_ERROR', 'Gagal memuat detail setoran.');
    }
    const setoran: SetoranUntukAksiWithDetail = loaded;

    // Cek status sebelum bankSampah.aktif agar status final selalu mengembalikan 409
    if (setoran.status !== 'DIAJUKAN') {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Setoran berstatus ${setoran.status} tidak dapat disetujui.`
      );
    }

    if (!setoran.bankSampah.aktif) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `Bank sampah ${setoran.bankSampah.nama} sedang nonaktif dan tidak dapat menyetujui setoran.`
      );
    }

    // Anti double-action: hanya boleh jalan jika status masih DIAJUKAN
    const updated = await tx.setoran.updateMany({
      where: { id, status: 'DIAJUKAN' },
      data: { status: 'DISETUJUI' },
    });
    if (updated.count === 0) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Setoran berstatus ${setoran.status} tidak dapat disetujui.`
      );
    }

    // Anti race condition lintas setoran: update kapasitas dengan guard SQL per item (urut jenisSampahId asc)
    const itemsKurang: KapasitasItemKurang[] = [];
    for (const detail of setoran.detailSetoran) {
      const affected = await tambahTerisiKgAtomic(
        tx,
        setoran.bankSampahId,
        detail.jenisSampahId,
        toNumber(detail.beratKg)
      );
      if (affected === 0) {
        const kapasitas = await tx.kapasitasBankSampah.findUnique({
          where: {
            bankSampahId_jenisSampahId: {
              bankSampahId: setoran.bankSampahId,
              jenisSampahId: detail.jenisSampahId,
            },
          },
          select: { kapasitasMaksKg: true, terisiKg: true },
        });
        const sisaKg = kapasitas
          ? Number((toNumber(kapasitas.kapasitasMaksKg) - toNumber(kapasitas.terisiKg)).toFixed(2))
          : 0;
        itemsKurang.push({
          jenisSampahId: detail.jenisSampahId,
          namaJenis: detail.jenisSampah.nama,
          dimintaKg: toNumber(detail.beratKg),
          sisaKg,
        });
      }
    }

    if (itemsKurang.length > 0) {
      const first = itemsKurang[0];
      throw new AppError(
        400,
        'CAPACITY_EXCEEDED',
        `Kapasitas ${first.namaJenis} di ${setoran.bankSampah.nama} tidak mencukupi (diajukan ${first.dimintaKg} kg, tersisa ${first.sisaKg} kg).`,
        itemsKurang
      );
    }

    await tx.logSetoran.create({
      data: {
        setoranId: id,
        statusSebelumnya: 'DIAJUKAN',
        statusBaru: 'DISETUJUI',
        aksi: 'APPROVE',
        aktor,
        keterangan: 'Kapasitas mencukupi, setoran disetujui',
      },
    });

    return getSetoranById(id, tx);
  });
}

/** DIAJUKAN -> DITOLAK: tidak mengubah terisiKg maupun saldoPoin. */
export async function rejectSetoran(id: number, alasanRaw: unknown, aktor: AktorRole) {
  const alasan = requireAlasan(alasanRaw);

  return prisma.$transaction(async (tx) => {
    const setoran = await loadSetoranUntukAksi(tx, id, false);

    const updated = await tx.setoran.updateMany({
      where: { id, status: 'DIAJUKAN' },
      data: { status: 'DITOLAK', alasanStatus: alasan },
    });
    if (updated.count === 0) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Setoran berstatus ${setoran.status} tidak dapat ditolak.`
      );
    }

    await tx.logSetoran.create({
      data: {
        setoranId: id,
        statusSebelumnya: 'DIAJUKAN',
        statusBaru: 'DITOLAK',
        aksi: 'REJECT',
        aktor,
        keterangan: alasan,
      },
    });

    return getSetoranById(id, tx);
  });
}

/** DISETUJUI -> SELESAI: tambah saldoPoin warga secara atomik (increment). */
export async function completeSetoran(id: number, aktor: AktorRole) {
  return prisma.$transaction(async (tx) => {
    const setoran = await loadSetoranUntukAksi(tx, id, false);

    const updated = await tx.setoran.updateMany({
      where: { id, status: 'DISETUJUI' },
      data: { status: 'SELESAI' },
    });
    if (updated.count === 0) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Setoran berstatus ${setoran.status} tidak dapat diselesaikan.`
      );
    }

    await tx.$executeRaw`
      UPDATE "KapasitasBankSampah" k
      SET "reservasiKg" = k."reservasiKg" - d."beratKg", "updatedAt" = NOW()
      FROM "DetailSetoran" d
      WHERE d."setoranId" = ${id} AND k."bankSampahId" = ${setoran.bankSampahId}
        AND k."jenisSampahId" = d."jenisSampahId"
    `;
    await tx.warga.update({
      where: { id: setoran.wargaId },
      data: { saldoPoin: { increment: setoran.totalPoin } },
    });

    await tx.logSetoran.create({
      data: {
        setoranId: id,
        statusSebelumnya: 'DISETUJUI',
        statusBaru: 'SELESAI',
        aksi: 'COMPLETE',
        aktor,
        keterangan: `Sampah diterima, +${setoran.totalPoin} poin untuk warga`,
      },
    });

    return getSetoranById(id, tx);
  });
}

/** DISETUJUI -> DIBATALKAN: kembalikan terisiKg semua item secara atomik. */
export async function cancelSetoran(id: number, alasanRaw: unknown, aktor: AktorRole) {
  const alasan = requireAlasan(alasanRaw);

  return prisma.$transaction(async (tx) => {
    const loaded = await loadSetoranUntukAksi(tx, id, true);
    if (!('detailSetoran' in loaded)) {
      throw new AppError(500, 'INTERNAL_SERVER_ERROR', 'Gagal memuat detail setoran.');
    }
    const setoran: SetoranUntukAksiWithDetail = loaded;

    const updated = await tx.setoran.updateMany({
      where: { id, status: 'DISETUJUI' },
      data: { status: 'DIBATALKAN', alasanStatus: alasan },
    });
    if (updated.count === 0) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Setoran berstatus ${setoran.status} tidak dapat dibatalkan.`
      );
    }

    // Kurangi kembali terisiKg (urut jenisSampahId asc)
    for (const detail of setoran.detailSetoran) {
      const affected = await kurangTerisiKgAtomic(
        tx,
        setoran.bankSampahId,
        detail.jenisSampahId,
        toNumber(detail.beratKg)
      );
      if (affected === 0) {
        throw new AppError(
          409,
          'CAPACITY_NOT_FOUND',
          `Slot kapasitas untuk ${detail.jenisSampah.nama} di ${setoran.bankSampah.nama} tidak ditemukan.`
        );
      }
    }

    await tx.logSetoran.create({
      data: {
        setoranId: id,
        statusSebelumnya: 'DISETUJUI',
        statusBaru: 'DIBATALKAN',
        aksi: 'CANCEL',
        aktor,
        keterangan: alasan,
      },
    });

    return getSetoranById(id, tx);
  });
}
