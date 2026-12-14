import type { Request, Response } from 'express';
import type { User, Warga } from '@prisma/client';
import prisma from '../lib/prisma';
import {
  clearAuthCookie,
  hashPassword,
  setAuthCookie,
  createSession,
  extractTokenFromRequest,
  sessionDigest,
  verifyPassword,
} from '../lib/auth';
import { parseRequiredString } from '../lib/request';
import { AppError } from '../middleware/errorHandler';

type UserWithWarga = User & {
  warga?: Pick<Warga, 'id' | 'nama' | 'noTelepon' | 'alamat' | 'saldoPoin'> | null;
};

function isDemoPassword(password: string) {
  return password === 'pengurus123' || password === 'warga123';
}

function serializeUser(user: UserWithWarga) {
  return {
    id: user.id,
    username: user.username,
    nama: user.nama,
    role: user.role,
    wargaId: user.wargaId,
    warga: user.warga ?? null,
  };
}

export async function loginHandler(req: Request, res: Response): Promise<void> {
  const body = req.body ?? {};
  const username = parseRequiredString(body.username, 'username').toLowerCase();
  const password = parseRequiredString(body.password, 'password');

  const user = await prisma.user.findUnique({
    where: { username },
    include: {
      warga: {
        select: { id: true, nama: true, noTelepon: true, alamat: true, saldoPoin: true },
      },
    },
  });

  if (!user || (process.env.NODE_ENV === 'production' && isDemoPassword(password)) ||
      !(await verifyPassword(password, user.passwordHash))) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email/username atau kata sandi salah.');
  }

  const token = await createSession(prisma, user.id);

  setAuthCookie(res, token);
  res.json({
    data: {
      user: serializeUser(user),
      token,
    },
  });
}

export async function registerHandler(req: Request, res: Response): Promise<void> {
  const body = req.body ?? {};
  const nama = parseRequiredString(body.nama, 'nama');
  const noTelepon = parseRequiredString(body.noTelepon, 'noTelepon');
  const alamat = parseRequiredString(body.alamat, 'alamat');
  const username = parseRequiredString(body.username, 'username').toLowerCase();
  const password = parseRequiredString(body.password, 'password');

  if (username.length < 3) {
    throw new AppError(400, 'VALIDATION_ERROR', 'username minimal 3 karakter.');
  }
  if (password.length < 6 || isDemoPassword(password)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Gunakan minimal 6 karakter dan hindari kata sandi demo.');
  }

  const passwordHash = await hashPassword(password);

  const { created, token } = await prisma.$transaction(async (tx) => {
    const warga = await tx.warga.create({
      data: { nama, noTelepon, alamat },
    });

    const created = await tx.user.create({
      data: {
        username,
        passwordHash,
        nama,
        role: 'WARGA',
        wargaId: warga.id,
      },
      include: {
        warga: {
          select: { id: true, nama: true, noTelepon: true, alamat: true, saldoPoin: true },
        },
      },
    });
    return { created, token: await createSession(tx, created.id) };
  });

  setAuthCookie(res, token);
  res.status(201).json({
    data: {
      user: serializeUser(created),
      token,
    },
  });
}

export async function logoutHandler(req: Request, res: Response): Promise<void> {
  const token = extractTokenFromRequest(req);
  if (token) await prisma.session.deleteMany({ where: { digest: sessionDigest(token) } });
  clearAuthCookie(res);
  res.json({ data: { loggedOut: true } });
}

export async function meHandler(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Sesi tidak valid atau belum login.');
  }

  const user = await prisma.user.findUnique({
    where: { id: req.user.userId },
    include: {
      warga: {
        select: { id: true, nama: true, noTelepon: true, alamat: true, saldoPoin: true },
      },
    },
  });

  if (!user) {
    clearAuthCookie(res);
    throw new AppError(401, 'UNAUTHORIZED', 'Akun pengguna tidak ditemukan.');
  }

  res.json({
    data: {
      user: serializeUser(user),
    },
  });
}
