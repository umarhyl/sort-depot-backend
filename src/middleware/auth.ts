import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '@prisma/client';
import { extractTokenFromRequest, verifyAuthToken } from '../lib/auth';
import { AppError } from './errorHandler';

export interface AuthenticatedUser {
  userId: number;
  username: string;
  nama: string;
  role: UserRole;
  wargaId: number | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = extractTokenFromRequest(req);
  if (!token) {
    next(new AppError(401, 'UNAUTHORIZED', 'Sesi tidak valid atau belum login. Silakan login terlebih dahulu.'));
    return;
  }

  const payload = verifyAuthToken(token);
  if (!payload) {
    next(new AppError(401, 'UNAUTHORIZED', 'Sesi login sudah berakhir atau tidak valid. Silakan login ulang.'));
    return;
  }

  req.user = {
    userId: payload.userId,
    username: payload.username,
    nama: payload.nama,
    role: payload.role,
    wargaId: payload.wargaId ?? null,
  };
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Sesi tidak valid atau belum login. Silakan login terlebih dahulu.'));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(new AppError(403, 'FORBIDDEN', 'Akses ditolak. Akun Anda tidak memiliki izin untuk aksi ini.'));
      return;
    }
    next();
  };
}
