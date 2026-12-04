import { KategoriSampah, MetodeSetoran, Prisma, StatusSetoran } from '@prisma/client';
import { parseDateOnly, parsePositiveInt } from './request';
import { AppError } from '../middleware/errorHandler';

const VALID_STATUS: ReadonlySet<string> = new Set(Object.values(StatusSetoran));
const VALID_METODE: ReadonlySet<string> = new Set(Object.values(MetodeSetoran));
const VALID_KATEGORI: ReadonlySet<string> = new Set(Object.values(KategoriSampah));

export const VALID_SORT_BY: ReadonlySet<string> = new Set([
  'createdAt',
  'jadwalTanggal',
  'totalBeratKg',
  'totalPoin',
]);

export interface SetoranListQuery {
  q?: unknown;
  status?: unknown;
  bankSampahId?: unknown;
  metode?: unknown;
  kategori?: unknown;
  dateFrom?: unknown;
  dateTo?: unknown;
  sortBy?: unknown;
  sortOrder?: unknown;
  page?: unknown;
  limit?: unknown;
}

function parseOptionalEnum(
  value: unknown,
  validSet: ReadonlySet<string>,
  fieldName: string
): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !validSet.has(value)) {
    throw new AppError(400, 'VALIDATION_ERROR', `${fieldName} tidak valid.`);
  }
  return value;
}

/**
 * Filter builder bersama untuk GET /api/setoran (BE-04) dan
 * GET /api/dashboard/summary (BE-05) agar definisi filter 100% konsisten.
 */
export function buildSetoranWhere(query: SetoranListQuery): Prisma.SetoranWhereInput {
  const where: Prisma.SetoranWhereInput = {};

  const q = typeof query.q === 'string' && query.q.trim() !== '' ? query.q.trim() : undefined;
  if (q) {
    where.OR = [
      { kodeSetoran: { contains: q, mode: 'insensitive' } },
      { warga: { nama: { contains: q, mode: 'insensitive' } } },
      { bankSampah: { nama: { contains: q, mode: 'insensitive' } } },
    ];
  }

  const status = parseOptionalEnum(query.status, VALID_STATUS, 'status');
  if (status) {
    where.status = status as StatusSetoran;
  }

  if (query.bankSampahId !== undefined && query.bankSampahId !== null && query.bankSampahId !== '') {
    where.bankSampahId = parsePositiveInt(query.bankSampahId, 'bankSampahId');
  }

  const metode = parseOptionalEnum(query.metode, VALID_METODE, 'metode');
  if (metode) {
    where.metode = metode as MetodeSetoran;
  }

  const kategori = parseOptionalEnum(query.kategori, VALID_KATEGORI, 'kategori');
  if (kategori) {
    where.detailSetoran = { some: { jenisSampah: { kategori: kategori as KategoriSampah } } };
  }

  if (query.dateFrom !== undefined && query.dateFrom !== null && query.dateFrom !== '') {
    where.jadwalTanggal = {
      ...(where.jadwalTanggal as Prisma.DateTimeFilter | undefined),
      gte: parseDateOnly(query.dateFrom, 'dateFrom'),
    };
  }

  if (query.dateTo !== undefined && query.dateTo !== null && query.dateTo !== '') {
    where.jadwalTanggal = {
      ...(where.jadwalTanggal as Prisma.DateTimeFilter | undefined),
      lte: parseDateOnly(query.dateTo, 'dateTo'),
    };
  }

  return where;
}

/** Validasi sortBy (whitelist) dengan default createdAt. */
export function parseSortBy(value: unknown): 'createdAt' | 'jadwalTanggal' | 'totalBeratKg' | 'totalPoin' {
  const raw = typeof value === 'string' && value !== '' ? value : 'createdAt';
  if (!VALID_SORT_BY.has(raw)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'sortBy hanya boleh createdAt, jadwalTanggal, totalBeratKg, atau totalPoin.'
    );
  }
  return raw as 'createdAt' | 'jadwalTanggal' | 'totalBeratKg' | 'totalPoin';
}

/** Validasi sortOrder dengan default desc. */
export function parseSortOrder(value: unknown): 'asc' | 'desc' {
  const raw = typeof value === 'string' && value !== '' ? value.toLowerCase() : 'desc';
  if (raw !== 'asc' && raw !== 'desc') {
    throw new AppError(400, 'VALIDATION_ERROR', 'sortOrder hanya boleh asc atau desc.');
  }
  return raw;
}

/** Validasi angka pagination dengan batas min/maks dan nilai default. */
export function parseIntInRange(
  value: unknown,
  fieldName: string,
  min: number,
  max: number,
  fallback: number
): number {
  if (value === undefined || value === null || value === '') return fallback;
  const num = Number(value);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `${fieldName} harus berupa bilangan bulat antara ${min} dan ${max}.`
    );
  }
  return num;
}
