import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { formatDateOnly, toNumber } from '../lib/format';
import { parsePositiveInt, resolveAktor } from '../lib/request';
import {
  buildSetoranWhere,
  parseIntInRange,
  parseSortBy,
  parseSortOrder,
  SetoranListQuery,
} from '../lib/setoranFilter';
import {
  createSetoran,
  deleteSetoran,
  getSetoranById,
  updateSetoran,
} from '../services/setoran.service';
import {
  approveSetoran,
  cancelSetoran,
  completeSetoran,
  rejectSetoran,
} from '../services/setoranTransaction.service';

export async function getSetoranDetailHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const data = await getSetoranById(id);
  res.json({ data });
}

export async function listSetoranHandler(req: Request, res: Response): Promise<void> {
  const query = req.query as SetoranListQuery;
  const where = buildSetoranWhere(query);

  const sortBy = parseSortBy(query.sortBy);
  const sortOrder = parseSortOrder(query.sortOrder);
  const page = parseIntInRange(query.page, 'page', 1, Number.MAX_SAFE_INTEGER, 1);
  const limit = parseIntInRange(query.limit, 'limit', 1, 50, 5);

  const [rows, totalItems] = await Promise.all([
    prisma.setoran.findMany({
      where,
      select: {
        id: true,
        kodeSetoran: true,
        status: true,
        metode: true,
        jadwalTanggal: true,
        totalBeratKg: true,
        totalPoin: true,
        createdAt: true,
        warga: { select: { id: true, nama: true } },
        bankSampah: { select: { id: true, nama: true } },
        _count: { select: { detailSetoran: true } },
      },
      orderBy: { [sortBy]: sortOrder },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.setoran.count({ where }),
  ]);

  const data = rows.map((row) => ({
    id: row.id,
    kodeSetoran: row.kodeSetoran,
    status: row.status,
    metode: row.metode,
    jadwalTanggal: formatDateOnly(row.jadwalTanggal),
    totalBeratKg: toNumber(row.totalBeratKg),
    totalPoin: row.totalPoin,
    warga: row.warga,
    bankSampah: row.bankSampah,
    jumlahItem: row._count.detailSetoran,
    createdAt: row.createdAt,
  }));

  res.json({
    data,
    meta: {
      page,
      limit,
      totalItems,
      totalPages: Math.ceil(totalItems / limit),
    },
  });
}

export async function createSetoranHandler(req: Request, res: Response): Promise<void> {
  const aktor = resolveAktor(req, 'Warga');
  const data = await createSetoran(req.body ?? {}, aktor);
  res.status(201).json({ data });
}

export async function updateSetoranHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const aktor = resolveAktor(req, 'Warga');
  const data = await updateSetoran(id, req.body ?? {}, aktor);
  res.json({ data });
}

export async function deleteSetoranHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const data = await deleteSetoran(id);
  res.json({ data });
}

export async function approveSetoranHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const aktor = resolveAktor(req, 'Pengurus');
  const data = await approveSetoran(id, aktor);
  res.json({ data });
}

export async function rejectSetoranHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const aktor = resolveAktor(req, 'Pengurus');
  const data = await rejectSetoran(id, req.body?.alasan, aktor);
  res.json({ data });
}

export async function completeSetoranHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const aktor = resolveAktor(req, 'Pengurus');
  const data = await completeSetoran(id, aktor);
  res.json({ data });
}

export async function cancelSetoranHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const aktor = resolveAktor(req, 'Pengurus');
  const data = await cancelSetoran(id, req.body?.alasan, aktor);
  res.json({ data });
}
