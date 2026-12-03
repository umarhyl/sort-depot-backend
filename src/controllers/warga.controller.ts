import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { parsePositiveInt, parseRequiredString } from '../lib/request';
import { AppError } from '../middleware/errorHandler';

export async function listWargaHandler(_req: Request, res: Response): Promise<void> {
  const data = await prisma.warga.findMany({
    orderBy: { nama: 'asc' },
  });
  res.json({ data });
}

export async function createWargaHandler(req: Request, res: Response): Promise<void> {
  const body = req.body ?? {};
  const nama = parseRequiredString(body.nama, 'nama');
  const noTelepon = parseRequiredString(body.noTelepon, 'noTelepon');
  const alamat = parseRequiredString(body.alamat, 'alamat');

  // saldoPoin sengaja tidak diambil dari request agar selalu default 0
  const data = await prisma.warga.create({
    data: { nama, noTelepon, alamat },
  });

  res.status(201).json({ data });
}

export async function updateWargaHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const body = req.body ?? {};

  const updateData: {
    nama?: string;
    noTelepon?: string;
    alamat?: string;
  } = {};

  if (body.nama !== undefined) updateData.nama = parseRequiredString(body.nama, 'nama');
  if (body.noTelepon !== undefined) updateData.noTelepon = parseRequiredString(body.noTelepon, 'noTelepon');
  if (body.alamat !== undefined) updateData.alamat = parseRequiredString(body.alamat, 'alamat');

  if (Object.keys(updateData).length === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Minimal satu field harus diisi untuk pembaruan.');
  }

  const data = await prisma.warga.update({
    where: { id },
    data: updateData,
  });

  res.json({ data });
}

export async function deleteWargaHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  await prisma.warga.delete({ where: { id } });
  res.json({ data: { id, deleted: true } });
}
