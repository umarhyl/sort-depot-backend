import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '@prisma/client';
import prisma from '../lib/prisma';
import { extractTokenFromRequest, sessionDigest } from '../lib/auth';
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

  prisma.session.findUnique({
    where: { digest: sessionDigest(token) },
    select: {
      expiresAt: true,
      user: { select: { id: true, username: true, nama: true, role: true, wargaId: true } },
    },
  }).then((session) => {
    if (!session || session.expiresAt <= new Date()) {
      next(new AppError(401, 'UNAUTHORIZED', 'Sesi berakhir. Silakan login ulang.'));
      return;
    }
    const { id, ...profile } = session.user;
    req.user = { userId: id, ...profile };
    next();
  }).catch(next);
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
