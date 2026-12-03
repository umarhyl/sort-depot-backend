import { KategoriSampah } from '@prisma/client';
import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { parsePositiveInt, parseRequiredString } from '../lib/request';
import { AppError } from '../middleware/errorHandler';

const VALID_KATEGORI: ReadonlySet<string> = new Set([
  'PLASTIK',
  'KERTAS',
  'LOGAM',
  'KACA',
  'MINYAK_JELANTAH',
  'ELEKTRONIK',
]);

function parseKategori(value: unknown): KategoriSampah {
  if (typeof value !== 'string' || !VALID_KATEGORI.has(value)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'kategori harus salah satu dari: PLASTIK, KERTAS, LOGAM, KACA, MINYAK_JELANTAH, ELEKTRONIK.'
    );
  }
  return value as KategoriSampah;
}

export async function listJenisSampahHandler(req: Request, res: Response): Promise<void> {
  const kategori = req.query.kategori !== undefined ? parseKategori(req.query.kategori) : undefined;

  const data = await prisma.jenisSampah.findMany({
    where: kategori ? { kategori } : undefined,
    orderBy: { nama: 'asc' },
  });

  res.json({ data });
}

export async function createJenisSampahHandler(req: Request, res: Response): Promise<void> {
  const body = req.body ?? {};
  const nama = parseRequiredString(body.nama, 'nama');
  const kategori = parseKategori(body.kategori);
  const poinPerKg = parsePositiveInt(body.poinPerKg, 'poinPerKg');

  const data = await prisma.jenisSampah.create({
    data: { nama, kategori, poinPerKg },
  });

  res.status(201).json({ data });
}

export async function updateJenisSampahHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const body = req.body ?? {};

  const updateData: {
    nama?: string;
    kategori?: KategoriSampah;
    poinPerKg?: number;
  } = {};

  if (body.nama !== undefined) updateData.nama = parseRequiredString(body.nama, 'nama');
  if (body.kategori !== undefined) updateData.kategori = parseKategori(body.kategori);
  if (body.poinPerKg !== undefined) updateData.poinPerKg = parsePositiveInt(body.poinPerKg, 'poinPerKg');

  if (Object.keys(updateData).length === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Minimal satu field harus diisi untuk pembaruan.');
  }

  const data = await prisma.jenisSampah.update({
    where: { id },
    data: updateData,
  });

  res.json({ data });
}

export async function deleteJenisSampahHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  await prisma.jenisSampah.delete({ where: { id } });
  res.json({ data: { id, deleted: true } });
}
