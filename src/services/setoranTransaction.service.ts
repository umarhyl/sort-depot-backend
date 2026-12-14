import { Prisma, StatusSetoran } from '@prisma/client';
import prisma, { sqlSchema } from '../lib/prisma';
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
  await tx.$queryRaw`SELECT id FROM ${sqlSchema}."Setoran" WHERE id = ${id} FOR UPDATE`;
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

async function lockKapasitas(tx: Prisma.TransactionClient, setoranId: number, bankSampahId: number) {
  return tx.$queryRaw<Array<{ jenisSampahId: number; kapasitasMaksKg: Prisma.Decimal; terisiKg: Prisma.Decimal }>>`
    SELECT k."jenisSampahId", k."kapasitasMaksKg", k."terisiKg"
    FROM ${sqlSchema}."KapasitasBankSampah" k
    JOIN ${sqlSchema}."DetailSetoran" d ON d."jenisSampahId" = k."jenisSampahId"
    WHERE d."setoranId" = ${setoranId} AND k."bankSampahId" = ${bankSampahId}
    ORDER BY k."jenisSampahId" FOR UPDATE OF k
  `;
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

    // Kunci urut untuk mencegah dua setoran memakai kapasitas yang sama bersamaan.
    const kapasitas = await lockKapasitas(tx, id, setoran.bankSampahId);
    const kapasitasMap = new Map(kapasitas.map((row) => [row.jenisSampahId, row]));
    const itemsKurang: KapasitasItemKurang[] = [];
    for (const detail of setoran.detailSetoran) {
      const slot = kapasitasMap.get(detail.jenisSampahId);
      if (!slot || slot.kapasitasMaksKg.minus(slot.terisiKg).lessThan(detail.beratKg)) {
        const sisaKg = slot ? toNumber(slot.kapasitasMaksKg.minus(slot.terisiKg)) : 0;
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

    await tx.$executeRaw`
      UPDATE ${sqlSchema}."KapasitasBankSampah" k
      SET "terisiKg" = k."terisiKg" + d."beratKg",
          "reservasiKg" = k."reservasiKg" + d."beratKg", "updatedAt" = NOW()
      FROM ${sqlSchema}."DetailSetoran" d
      WHERE d."setoranId" = ${id} AND k."bankSampahId" = ${setoran.bankSampahId}
        AND k."jenisSampahId" = d."jenisSampahId"
    `;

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

    await lockKapasitas(tx, id, setoran.bankSampahId);
    await tx.$executeRaw`
      UPDATE ${sqlSchema}."KapasitasBankSampah" k
      SET "reservasiKg" = k."reservasiKg" - d."beratKg", "updatedAt" = NOW()
      FROM ${sqlSchema}."DetailSetoran" d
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

    const kapasitas = await lockKapasitas(tx, id, setoran.bankSampahId);
    const jenisTersedia = new Set(kapasitas.map((slot) => slot.jenisSampahId));
    for (const detail of setoran.detailSetoran) {
      if (!jenisTersedia.has(detail.jenisSampahId)) {
        throw new AppError(
          409,
          'CAPACITY_NOT_FOUND',
          `Slot kapasitas untuk ${detail.jenisSampah.nama} di ${setoran.bankSampah.nama} tidak ditemukan.`
        );
      }
    }

    await tx.$executeRaw`
      UPDATE ${sqlSchema}."KapasitasBankSampah" k
      SET "terisiKg" = k."terisiKg" - d."beratKg",
          "reservasiKg" = k."reservasiKg" - d."beratKg", "updatedAt" = NOW()
      FROM ${sqlSchema}."DetailSetoran" d
      WHERE d."setoranId" = ${id} AND k."bankSampahId" = ${setoran.bankSampahId}
        AND k."jenisSampahId" = d."jenisSampahId"
    `;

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
