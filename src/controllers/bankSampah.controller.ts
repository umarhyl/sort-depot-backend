import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { parsePositiveInt, parseRequiredString } from '../lib/request';
import { AppError } from '../middleware/errorHandler';

function parseOptionalAktif(value: unknown): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    throw new AppError(400, 'VALIDATION_ERROR', 'aktif harus berupa boolean.');
  }
  return value;
}

export async function listBankSampahHandler(req: Request, res: Response): Promise<void> {
  const { aktif } = req.query;
  let aktifFilter: boolean | undefined;
  if (aktif !== undefined) {
    if (aktif === 'true') aktifFilter = true;
    else if (aktif === 'false') aktifFilter = false;
    else throw new AppError(400, 'VALIDATION_ERROR', 'Filter aktif harus bernilai true atau false.');
  }

  const data = await prisma.bankSampah.findMany({
    where: aktifFilter !== undefined ? { aktif: aktifFilter } : undefined,
    orderBy: { nama: 'asc' },
  });

  res.json({ data });
}

export async function createBankSampahHandler(req: Request, res: Response): Promise<void> {
  const body = req.body ?? {};
  const nama = parseRequiredString(body.nama, 'nama');
  const kecamatan = parseRequiredString(body.kecamatan, 'kecamatan');
  const alamat = parseRequiredString(body.alamat, 'alamat');
  const aktif = parseOptionalAktif(body.aktif) ?? true;

  const data = await prisma.bankSampah.create({
    data: { nama, kecamatan, alamat, aktif },
  });

  res.status(201).json({ data });
}

export async function updateBankSampahHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const body = req.body ?? {};

  const updateData: {
    nama?: string;
    kecamatan?: string;
    alamat?: string;
    aktif?: boolean;
  } = {};

  if (body.nama !== undefined) updateData.nama = parseRequiredString(body.nama, 'nama');
  if (body.kecamatan !== undefined) updateData.kecamatan = parseRequiredString(body.kecamatan, 'kecamatan');
  if (body.alamat !== undefined) updateData.alamat = parseRequiredString(body.alamat, 'alamat');
  if (body.aktif !== undefined) updateData.aktif = parseOptionalAktif(body.aktif);

  if (Object.keys(updateData).length === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Minimal satu field harus diisi untuk pembaruan.');
  }

  const data = await prisma.bankSampah.update({
    where: { id },
    data: updateData,
  });

  res.json({ data });
}

export async function deleteBankSampahHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  await prisma.bankSampah.delete({ where: { id } });
  res.json({ data: { id, deleted: true } });
}
