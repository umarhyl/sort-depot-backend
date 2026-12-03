import { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError } from '../middleware/errorHandler';

export type AktorRole = 'Warga' | 'Pengurus';

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function toFiniteNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return NaN;
}

export function parsePositiveInt(value: unknown, fieldName: string): number {
  const num = toFiniteNumber(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError(400, 'VALIDATION_ERROR', `${fieldName} harus berupa bilangan bulat positif.`);
  }
  return num;
}

export function parsePositiveNumber(value: unknown, fieldName: string): number {
  const num = toFiniteNumber(value);
  if (!Number.isFinite(num) || num <= 0) {
    throw new AppError(400, 'VALIDATION_ERROR', `${fieldName} harus berupa angka lebih dari 0.`);
  }
  return num;
}

export function parseDateOnly(value: unknown, fieldName: string): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new AppError(400, 'VALIDATION_ERROR', `${fieldName} harus berformat YYYY-MM-DD.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new AppError(400, 'VALIDATION_ERROR', `${fieldName} bukan tanggal kalender yang valid.`);
  }
  return date;
}

export function parseRequiredString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new AppError(400, 'VALIDATION_ERROR', `${fieldName} wajib diisi.`);
  }
  return value.trim();
}

export function resolveAktor(req: Request, fallback: AktorRole): AktorRole {
  const raw =
    typeof req.body?.aktor === 'string'
      ? req.body.aktor
      : req.header('X-Actor-Role');

  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'warga') return 'Warga';
    if (normalized === 'pengurus') return 'Pengurus';
  }

  return fallback;
}
