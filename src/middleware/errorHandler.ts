import { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';

export class AppError extends Error {
  statusCode: number;
  code: string;
  details: unknown[];

  constructor(statusCode: number, code: string, message: string, details: unknown[] = []) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof Error && 'type' in err && err.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Format JSON tidak valid.', details: [] } });
    return;
  }
  if (err instanceof Error && 'type' in err && err.type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Ukuran permintaan terlalu besar.', details: [] } });
    return;
  }
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002' && Array.isArray(err.meta?.target) && err.meta.target.includes('jadwalTanggal')) {
      res.status(409).json({ error: {
        code: 'DUPLICATE_SUBMISSION',
        message: 'Pengajuan pada bank dan tanggal yang sama sudah tersedia.',
        details: [],
      } });
      return;
    }

    if (err.code === 'P2002') {
      res.status(409).json({
        error: {
          code: 'DUPLICATE_RECORD',
          message: 'Data yang sama sudah terdaftar.',
          details: Array.isArray(err.meta?.target) ? err.meta.target : [],
        },
      });
      return;
    }

    if (err.code === 'P2025') {
      res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Data tidak ditemukan.',
          details: [],
        },
      });
      return;
    }

    if (err.code === 'P2003') {
      res.status(409).json({
        error: {
          code: 'RELATION_CONFLICT',
          message: 'Data masih digunakan oleh transaksi lain dan tidak dapat dihapus.',
          details: [],
        },
      });
      return;
    }
  }

  // PostgreSQL ON DELETE RESTRICT (code 23001) dilempar sebagai PrismaClientUnknownRequestError di Prisma 6
  if (
    err instanceof Prisma.PrismaClientUnknownRequestError &&
    (err.message.includes('code: "23001"') || err.message.includes('violates RESTRICT'))
  ) {
    res.status(409).json({
      error: {
        code: 'RELATION_CONFLICT',
        message: 'Data masih digunakan oleh transaksi lain dan tidak dapat dihapus.',
        details: [],
      },
    });
    return;
  }

  console.error(err);
  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Terjadi kesalahan pada server.',
      details: [],
    },
  });
}
