import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { formatDateOnly, toNumber } from '../lib/format';
import { AktorRole, parsePositiveInt } from '../lib/request';
import { AppError } from '../middleware/errorHandler';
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

function getAktorFromReq(req: Request): AktorRole {
  return req.user?.role === 'PENGURUS' ? 'Pengurus' : 'Warga';
}

export async function getSetoranDetailHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const data = await getSetoranById(id);
  if (req.user?.role === 'WARGA' && data.warga.id !== req.user.wargaId) {
    throw new AppError(403, 'FORBIDDEN', 'Anda tidak memiliki akses ke tiket setoran milik warga lain.');
  }
  res.json({ data });
}

export async function listSetoranHandler(req: Request, res: Response): Promise<void> {
  const query = req.query as SetoranListQuery;
  const where = buildSetoranWhere(query);
  if (req.user?.role === 'WARGA') {
    where.wargaId = req.user.wargaId ?? -1;
  }

  const sortBy = parseSortBy(query.sortBy);
  const sortOrder = parseSortOrder(query.sortOrder);
  const page = parseIntInRange(query.page, 'page', 1, Number.MAX_SAFE_INTEGER, 1);
  const limit = parseIntInRange(query.limit, 'limit', 1, 50, 5);
  if ((page - 1) * limit > 2147483647) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Nomor halaman terlalu besar.');
  }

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
      orderBy: [{ [sortBy]: sortOrder }, { id: sortOrder }],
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
  const aktor = getAktorFromReq(req);
  const body = { ...(req.body ?? {}) };
  if (req.user?.role === 'WARGA') {
    if (!req.user.wargaId) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Akun warga belum terhubung dengan profil warga.');
    }
    body.wargaId = req.user.wargaId;
  }
  const data = await createSetoran(body, aktor);
  res.status(201).json({ data });
}

export async function updateSetoranHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const aktor = getAktorFromReq(req);
  const isWarga = req.user?.role === 'WARGA';
  const expectedWargaId = isWarga ? (req.user?.wargaId ?? -1) : undefined;
  const body = { ...(req.body ?? {}) };
  if (isWarga) {
    body.wargaId = expectedWargaId;
  }
  const data = await updateSetoran(id, body, aktor, expectedWargaId);
  res.json({ data });
}

export async function deleteSetoranHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const expectedWargaId = req.user?.role === 'WARGA' ? (req.user?.wargaId ?? -1) : undefined;
  const data = await deleteSetoran(id, expectedWargaId);
  res.json({ data });
}

export async function approveSetoranHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const aktor = getAktorFromReq(req);
  const data = await approveSetoran(id, aktor);
  res.json({ data });
}

export async function rejectSetoranHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const aktor = getAktorFromReq(req);
  const data = await rejectSetoran(id, req.body?.alasan, aktor);
  res.json({ data });
}

export async function completeSetoranHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const aktor = getAktorFromReq(req);
  const data = await completeSetoran(id, aktor);
  res.json({ data });
}

export async function cancelSetoranHandler(req: Request, res: Response): Promise<void> {
  const id = parsePositiveInt(req.params.id, 'id');
  const aktor = getAktorFromReq(req);
  const data = await cancelSetoran(id, req.body?.alasan, aktor);
  res.json({ data });
}
