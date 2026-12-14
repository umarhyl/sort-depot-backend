import type { Request, Response } from 'express';
import type { User, Warga } from '@prisma/client';
import prisma from '../lib/prisma';
import {
  clearAuthCookie,
  hashPassword,
  setAuthCookie,
  signAuthToken,
  verifyPassword,
} from '../lib/auth';
import { parseRequiredString } from '../lib/request';
import { AppError } from '../middleware/errorHandler';

type UserWithWarga = User & {
  warga?: Pick<Warga, 'id' | 'nama' | 'noTelepon' | 'alamat' | 'saldoPoin'> | null;
};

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

  if (!user || !verifyPassword(password, user.passwordHash)) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email/username atau kata sandi salah.');
  }

  const token = signAuthToken({
    userId: user.id,
    username: user.username,
    nama: user.nama,
    role: user.role,
    wargaId: user.wargaId,
  });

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
  if (password.length < 6) {
    throw new AppError(400, 'VALIDATION_ERROR', 'password minimal 6 karakter.');
  }

  const passwordHash = hashPassword(password);

  const created = await prisma.$transaction(async (tx) => {
    const warga = await tx.warga.create({
      data: { nama, noTelepon, alamat },
    });

    return tx.user.create({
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
  });

  const token = signAuthToken({
    userId: created.id,
    username: created.username,
    nama: created.nama,
    role: created.role,
    wargaId: created.wargaId,
  });

  setAuthCookie(res, token);
  res.status(201).json({
    data: {
      user: serializeUser(created),
      token,
    },
  });
}

export async function logoutHandler(_req: Request, res: Response): Promise<void> {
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
