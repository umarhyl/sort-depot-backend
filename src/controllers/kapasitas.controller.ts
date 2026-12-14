import { Request, Response } from 'express';
import prisma, { sqlSchema } from '../lib/prisma';
import { NumericLike, toNumber } from '../lib/format';
import { parsePositiveInt, parsePositiveNumber } from '../lib/request';
import { AppError } from '../middleware/errorHandler';
import { angkutKapasitas } from '../services/kapasitasAngkut.service';

interface KapasitasPayload {
  id: number;
  bankSampahId: number;
  jenisSampahId: number;
  kapasitasMaksKg: number;
  terisiKg: number;
  reservasiKg: number;
  sisaKg: number;
  persenTerisi: number;
  updatedAt: Date;
  bankSampah: { id: number; nama: string; aktif: boolean };
  jenisSampah: { id: number; nama: string; kategori: string; poinPerKg: number };
}

interface KapasitasRow {
  id: number;
  bankSampahId: number;
  jenisSampahId: number;
  kapasitasMaksKg: NumericLike;
  terisiKg: NumericLike;
  reservasiKg: NumericLike;
  updatedAt: Date;
  bankSampah: { id: number; nama: string; aktif: boolean };
  jenisSampah: { id: number; nama: string; kategori: string; poinPerKg: number };
}

function mapKapasitasPayload(row: KapasitasRow): KapasitasPayload {
  const kapasitasMaksKg = toNumber(row.kapasitasMaksKg);
  const terisiKg = toNumber(row.terisiKg);
  return {
    id: row.id,
    bankSampahId: row.bankSampahId,
    jenisSampahId: row.jenisSampahId,
    kapasitasMaksKg,
    terisiKg,
    reservasiKg: toNumber(row.reservasiKg),
    sisaKg: Number((kapasitasMaksKg - terisiKg).toFixed(2)),
    persenTerisi: kapasitasMaksKg > 0 ? Math.round((terisiKg / kapasitasMaksKg) * 100) : 0,
    updatedAt: row.updatedAt,
    bankSampah: row.bankSampah,
    jenisSampah: row.jenisSampah,
  };
}

export async function listKapasitasHandler(req: Request, res: Response): Promise<void> {
  const rawBankId = req.query.bankSampahId;
  const where =
    rawBankId !== undefined && rawBankId !== null && rawBankId !== ''
      ? { bankSampahId: parsePositiveInt(rawBankId, 'bankSampahId') }
      : {};

  const rows = await prisma.kapasitasBankSampah.findMany({
    where,
    include: {
      bankSampah: { select: { id: true, nama: true, aktif: true } },
      jenisSampah: { select: { id: true, nama: true, kategori: true, poinPerKg: true } },
    },
    orderBy: [{ bankSampah: { nama: 'asc' } }, { jenisSampah: { nama: 'asc' } }],
  });

  res.json({ data: rows.map(mapKapasitasPayload) });
}

export async function createKapasitasHandler(req: Request, res: Response): Promise<void> {
  const body = req.body ?? {};
  const bankSampahId = parsePositiveInt(body.bankSampahId, 'bankSampahId');
  const jenisSampahId = parsePositiveInt(body.jenisSampahId, 'jenisSampahId');
  const kapasitasMaksKg = parsePositiveNumber(body.kapasitasMaksKg, 'kapasitasMaksKg');

  const [bank, jenis] = await Promise.all([
    prisma.bankSampah.findUnique({ where: { id: bankSampahId }, select: { id: true, nama: true, aktif: true } }),
    prisma.jenisSampah.findUnique({ where: { id: jenisSampahId }, select: { id: true, nama: true, kategori: true, poinPerKg: true } }),
  ]);
  if (!bank) {
    throw new AppError(404, 'NOT_FOUND', `Bank sampah dengan ID ${bankSampahId} tidak ditemukan.`);
  }
  if (!jenis) {
    throw new AppError(404, 'NOT_FOUND', `Jenis sampah dengan ID ${jenisSampahId} tidak ditemukan.`);
  }

  const duplicate = await prisma.kapasitasBankSampah.findUnique({
    where: { bankSampahId_jenisSampahId: { bankSampahId, jenisSampahId } },
    select: { id: true },
  });
  if (duplicate) {
    throw new AppError(
      409,
      'DUPLICATE_RECORD',
      `Kapasitas untuk kombinasi bank sampah dan jenis sampah tersebut sudah terdaftar.`
    );
  }

  const created = await prisma.kapasitasBankSampah.create({
    data: { bankSampahId, jenisSampahId, kapasitasMaksKg, terisiKg: 0 },
    include: {
      bankSampah: { select: { id: true, nama: true, aktif: true } },
      jenisSampah: { select: { id: true, nama: true, kategori: true, poinPerKg: true } },
    },
  });

  res.status(201).json({ data: mapKapasitasPayload(created) });
}

export async function updateKapasitasHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const kapasitasMaksKg = parsePositiveNumber(req.body?.kapasitasMaksKg, 'kapasitasMaksKg');

  const data = await prisma.$transaction(async (tx) => {
    const existing = await tx.kapasitasBankSampah.findUnique({
      where: { id },
      include: {
        bankSampah: { select: { id: true, nama: true, aktif: true } },
        jenisSampah: { select: { id: true, nama: true, kategori: true, poinPerKg: true } },
      },
    });
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', `Kapasitas gudang dengan ID ${id} tidak ditemukan.`);
    }

    const terisiKg = toNumber(existing.terisiKg);
    if (kapasitasMaksKg < terisiKg) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `kapasitasMaksKg (${kapasitasMaksKg}) tidak boleh lebih kecil dari terisiKg saat ini (${terisiKg}).`
      );
    }

    // Conditional update atomik: guard membaca terisiKg terbaru di DB agar tidak race dengan approve
    const updated = await tx.$executeRaw`
      UPDATE ${sqlSchema}."KapasitasBankSampah"
      SET "kapasitasMaksKg" = ${kapasitasMaksKg}::numeric, "updatedAt" = NOW()
      WHERE "id" = ${id} AND "terisiKg" <= ${kapasitasMaksKg}::numeric
    `;
    if (updated === 0) {
      const fresh = await tx.kapasitasBankSampah.findUnique({
        where: { id },
        select: { terisiKg: true },
      });
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `kapasitasMaksKg (${kapasitasMaksKg}) tidak boleh lebih kecil dari terisiKg saat ini (${toNumber(fresh?.terisiKg)}).`
      );
    }

    return tx.kapasitasBankSampah.findUniqueOrThrow({
      where: { id },
      include: {
        bankSampah: { select: { id: true, nama: true, aktif: true } },
        jenisSampah: { select: { id: true, nama: true, kategori: true, poinPerKg: true } },
      },
    });
  });

  res.json({ data: mapKapasitasPayload(data) });
}

export async function angkutKapasitasHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const data = await angkutKapasitas(id, req.body?.beratAngkutKg);
  res.json({ data });
}

