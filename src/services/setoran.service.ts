import { MetodeSetoran, Prisma } from '@prisma/client';
import prisma, { databaseSchema } from '../lib/prisma';
import { calcSubtotalPoin, formatDateOnly, toNumber } from '../lib/format';
import { AktorRole, parseDateOnly, parsePositiveInt, parsePositiveNumber } from '../lib/request';
import { AppError } from '../middleware/errorHandler';

type DbClient = Prisma.TransactionClient | typeof prisma;

export interface SetoranMutationInput {
  wargaId: unknown;
  bankSampahId: unknown;
  metode: unknown;
  jadwalTanggal: unknown;
  catatan?: unknown;
  items: unknown;
}

const VALID_METODE: ReadonlySet<string> = new Set(['ANTAR_SENDIRI', 'JEMPUT']);

function parseMetode(value: unknown): MetodeSetoran {
  if (typeof value !== 'string' || !VALID_METODE.has(value)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'metode harus bernilai ANTAR_SENDIRI atau JEMPUT.');
  }
  return value as MetodeSetoran;
}

function parseCatatan(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'catatan harus berupa teks.');
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function parseItems(value: unknown): Array<{ jenisSampahId: number; beratKg: number }> {
  if (!Array.isArray(value) || value.length === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'items wajib berisi minimal 1 jenis sampah.');
  }

  const seen = new Set<number>();
  return value.map((raw, idx) => {
    if (!raw || typeof raw !== 'object') {
      throw new AppError(400, 'VALIDATION_ERROR', `items[${idx}] tidak valid.`);
    }
    const item = raw as Record<string, unknown>;
    const jenisSampahId = parsePositiveInt(item.jenisSampahId, `items[${idx}].jenisSampahId`);
    const beratKg = parsePositiveNumber(item.beratKg, `items[${idx}].beratKg`);

    if (seen.has(jenisSampahId)) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Jenis sampah tidak boleh duplikat dalam satu setoran.'
      );
    }
    seen.add(jenisSampahId);

    return { jenisSampahId, beratKg };
  });
}

async function prepareSetoranMutation(
  tx: Prisma.TransactionClient,
  input: SetoranMutationInput,
  excludeSetoranId?: number
) {
  const wargaId = parsePositiveInt(input.wargaId, 'wargaId');
  const bankSampahId = parsePositiveInt(input.bankSampahId, 'bankSampahId');
  const metode = parseMetode(input.metode);
  const jadwalTanggal = parseDateOnly(input.jadwalTanggal, 'jadwalTanggal');
  const catatan = parseCatatan(input.catatan);
  const items = parseItems(input.items);

  const [warga, bankSampah] = await Promise.all([
    tx.warga.findUnique({ where: { id: wargaId }, select: { id: true } }),
    tx.bankSampah.findUnique({ where: { id: bankSampahId }, select: { id: true, nama: true, aktif: true } }),
  ]);

  if (!warga) {
    throw new AppError(404, 'NOT_FOUND', `Warga dengan ID ${wargaId} tidak ditemukan.`);
  }
  if (!bankSampah) {
    throw new AppError(404, 'NOT_FOUND', `Bank sampah dengan ID ${bankSampahId} tidak ditemukan.`);
  }
  if (!bankSampah.aktif) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Bank sampah ${bankSampah.nama} sedang nonaktif dan tidak menerima setoran.`
    );
  }

  const jenisIds = items.map((item) => item.jenisSampahId);
  const kapasitasList = await tx.kapasitasBankSampah.findMany({
    where: {
      bankSampahId,
      jenisSampahId: { in: jenisIds },
    },
    include: {
      jenisSampah: { select: { id: true, poinPerKg: true } },
    },
  });

  if (kapasitasList.length !== jenisIds.length) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Satu atau lebih jenis sampah tidak terdaftar pada kapasitas bank sampah tujuan.'
    );
  }

  const duplicate = await tx.setoran.findFirst({
    where: {
      wargaId,
      bankSampahId,
      jadwalTanggal,
      status: 'DIAJUKAN',
      ...(excludeSetoranId !== undefined ? { id: { not: excludeSetoranId } } : {}),
    },
    select: { id: true },
  });

  if (duplicate) {
    throw new AppError(
      409,
      'DUPLICATE_SUBMISSION',
      'Warga sudah memiliki pengajuan setoran berstatus DIAJUKAN pada bank sampah dan tanggal yang sama.'
    );
  }

  const poinMap = new Map(kapasitasList.map((k) => [k.jenisSampahId, k.jenisSampah.poinPerKg]));
  const detailRows = items.map((item) => {
    const poinPerKgSnapshot = poinMap.get(item.jenisSampahId)!;
    return {
      jenisSampahId: item.jenisSampahId,
      beratKg: item.beratKg,
      poinPerKgSnapshot,
      subtotalPoin: calcSubtotalPoin(item.beratKg, poinPerKgSnapshot),
    };
  });

  const totalBeratKg = Number(detailRows.reduce((sum, d) => sum + d.beratKg, 0).toFixed(2));
  const totalPoin = detailRows.reduce((sum, d) => sum + d.subtotalPoin, 0);
  if (totalBeratKg >= 1e8 || !Number.isSafeInteger(totalPoin) || totalPoin > 2147483647) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Total berat atau poin melebihi batas penyimpanan.');
  }

  return {
    wargaId,
    bankSampahId,
    metode,
    jadwalTanggal,
    catatan,
    detailRows,
    totalBeratKg,
    totalPoin,
  };
}

async function generateKodeSetoran(tx: Prisma.TransactionClient, jadwalTanggal: Date): Promise<string> {
  const ymd = jadwalTanggal.toISOString().slice(0, 10).replace(/-/g, '');

  const [row] = await tx.$queryRaw<Array<{ seq: bigint }>>`SELECT nextval(format('%I.%I', ${databaseSchema}, 'ticket_number')::regclass) AS seq`;
  return `SD-${ymd}-${String(row.seq).padStart(3, '0')}`;
}

export async function getSetoranById(id: number, db: DbClient = prisma) {
  const setoran = await db.setoran.findUnique({
    where: { id },
    include: {
      warga: {
        select: { id: true, nama: true, noTelepon: true, saldoPoin: true },
      },
      bankSampah: {
        select: { id: true, nama: true, kecamatan: true, aktif: true },
      },
      detailSetoran: {
        include: {
          jenisSampah: {
            select: { nama: true, kategori: true },
          },
        },
        orderBy: { id: 'asc' },
      },
      logSetoran: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      },
    },
  });

  if (!setoran) {
    throw new AppError(404, 'NOT_FOUND', `Setoran dengan ID ${id} tidak ditemukan.`);
  }

  const jenisIds = setoran.detailSetoran.map((d) => d.jenisSampahId);
  const kapasitasRows = jenisIds.length
    ? await db.kapasitasBankSampah.findMany({
        where: {
          bankSampahId: setoran.bankSampahId,
          jenisSampahId: { in: jenisIds },
        },
        select: { jenisSampahId: true, kapasitasMaksKg: true, terisiKg: true },
      })
    : [];

  const sisaMap = new Map(
    kapasitasRows.map((k) => [
      k.jenisSampahId,
      Number((toNumber(k.kapasitasMaksKg) - toNumber(k.terisiKg)).toFixed(2)),
    ])
  );

  return {
    id: setoran.id,
    kodeSetoran: setoran.kodeSetoran,
    status: setoran.status,
    metode: setoran.metode,
    jadwalTanggal: formatDateOnly(setoran.jadwalTanggal),
    totalBeratKg: toNumber(setoran.totalBeratKg),
    totalPoin: setoran.totalPoin,
    catatan: setoran.catatan,
    alasanStatus: setoran.alasanStatus,
    warga: setoran.warga,
    bankSampah: setoran.bankSampah,
    detailSetoran: setoran.detailSetoran.map((d) => ({
      id: d.id,
      jenisSampahId: d.jenisSampahId,
      namaJenis: d.jenisSampah.nama,
      kategori: d.jenisSampah.kategori,
      beratKg: toNumber(d.beratKg),
      poinPerKgSnapshot: d.poinPerKgSnapshot,
      subtotalPoin: d.subtotalPoin,
      sisaKapasitasKg: sisaMap.get(d.jenisSampahId) ?? 0,
    })),
    logSetoran: setoran.logSetoran,
  };
}

export async function createSetoran(input: SetoranMutationInput, aktor: AktorRole) {
  return prisma.$transaction(async (tx) => {
    const data = await prepareSetoranMutation(tx, input);
    const kodeSetoran = await generateKodeSetoran(tx, data.jadwalTanggal);

    const created = await tx.setoran.create({
      data: {
        kodeSetoran,
        wargaId: data.wargaId,
        bankSampahId: data.bankSampahId,
        metode: data.metode,
        jadwalTanggal: data.jadwalTanggal,
        status: 'DIAJUKAN',
        totalBeratKg: data.totalBeratKg,
        totalPoin: data.totalPoin,
        catatan: data.catatan,
        detailSetoran: { create: data.detailRows },
        logSetoran: {
          create: {
            statusSebelumnya: null,
            statusBaru: 'DIAJUKAN',
            aksi: 'CREATE',
            aktor,
            keterangan: 'Pengajuan setoran dibuat',
          },
        },
      },
      select: { id: true },
    });

    return getSetoranById(created.id, tx);
  });
}

export async function updateSetoran(
  id: number,
  input: SetoranMutationInput,
  aktor: AktorRole,
  expectedWargaId?: number
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.setoran.findUnique({
      where: { id },
      select: { id: true, status: true, wargaId: true },
    });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', `Setoran dengan ID ${id} tidak ditemukan.`);
    }
    if (expectedWargaId !== undefined && existing.wargaId !== expectedWargaId) {
      throw new AppError(403, 'FORBIDDEN', 'Anda tidak memiliki izin mengubah tiket setoran milik warga lain.');
    }
    if (existing.status !== 'DIAJUKAN') {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Setoran berstatus ${existing.status} tidak dapat diubah.`
      );
    }

    const data = await prepareSetoranMutation(tx, input, id);

    // Conditional updateMany mencegah race condition jika status berubah sebelum commit
    const updated = await tx.setoran.updateMany({
      where: { id, status: 'DIAJUKAN', wargaId: expectedWargaId },
      data: {
        wargaId: data.wargaId,
        bankSampahId: data.bankSampahId,
        metode: data.metode,
        jadwalTanggal: data.jadwalTanggal,
        catatan: data.catatan,
        totalBeratKg: data.totalBeratKg,
        totalPoin: data.totalPoin,
      },
    });
    if (updated.count === 0) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        'Setoran tidak lagi berstatus DIAJUKAN dan tidak dapat diubah.'
      );
    }

    await tx.detailSetoran.deleteMany({ where: { setoranId: id } });
    await tx.detailSetoran.createMany({
      data: data.detailRows.map((d) => ({ ...d, setoranId: id })),
    });
    await tx.logSetoran.create({
      data: {
        setoranId: id,
        statusSebelumnya: 'DIAJUKAN',
        statusBaru: 'DIAJUKAN',
        aksi: 'UPDATE',
        aktor,
        keterangan: 'Pengajuan setoran diperbarui',
      },
    });

    return getSetoranById(id, tx);
  });
}

export async function deleteSetoran(id: number, expectedWargaId?: number) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.setoran.findUnique({
      where: { id },
      select: { id: true, status: true, wargaId: true },
    });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', `Setoran dengan ID ${id} tidak ditemukan.`);
    }
    if (expectedWargaId !== undefined && existing.wargaId !== expectedWargaId) {
      throw new AppError(403, 'FORBIDDEN', 'Anda tidak memiliki izin menghapus tiket setoran milik warga lain.');
    }
    if (existing.status !== 'DIAJUKAN') {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Setoran berstatus ${existing.status} tidak dapat dihapus.`
      );
    }

    const deleted = await tx.setoran.deleteMany({
      where: { id, status: 'DIAJUKAN', wargaId: expectedWargaId },
    });
    if (deleted.count === 0) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        'Setoran tidak lagi berstatus DIAJUKAN dan tidak dapat dihapus.'
      );
    }

    return { id, deleted: true };
  });
}
