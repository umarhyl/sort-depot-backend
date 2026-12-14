import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { toNumber } from '../lib/format';
import { parsePositiveInt } from '../lib/request';

export async function getSetoranFormOptionsHandler(req: Request, res: Response): Promise<void> {
  const rawBankId = req.query.bankSampahId;
  const bankSampahId = rawBankId !== undefined && rawBankId !== null && rawBankId !== ''
    ? parsePositiveInt(rawBankId, 'bankSampahId')
    : undefined;

  const isWarga = req.user?.role === 'WARGA';
  const [warga, bankSampah, kapasitasRows] = await Promise.all([
    prisma.warga.findMany({
      where: isWarga ? { id: req.user?.wargaId ?? -1 } : undefined,
      select: { id: true, nama: true, noTelepon: true, saldoPoin: true },
      orderBy: { nama: 'asc' },
    }),
    prisma.bankSampah.findMany({
      where: { aktif: true },
      select: { id: true, nama: true, kecamatan: true },
      orderBy: { nama: 'asc' },
    }),
    bankSampahId === undefined ? Promise.resolve([]) : prisma.kapasitasBankSampah.findMany({
      where: { bankSampahId },
      include: { jenisSampah: { select: { id: true, nama: true, kategori: true, poinPerKg: true } } },
      orderBy: { jenisSampah: { nama: 'asc' } },
    }),
  ]);

  let jenisSampah: Array<{
    id: number;
    nama: string;
    kategori: string;
    poinPerKg: number;
    kapasitasMaksKg: number;
    terisiKg: number;
    sisaKg: number;
  }> = [];

  if (bankSampahId !== undefined) {
    jenisSampah = kapasitasRows.map((row) => {
      const kapasitasMaksKg = toNumber(row.kapasitasMaksKg);
      const terisiKg = toNumber(row.terisiKg);
      return {
        id: row.jenisSampah.id,
        nama: row.jenisSampah.nama,
        kategori: row.jenisSampah.kategori,
        poinPerKg: row.jenisSampah.poinPerKg,
        kapasitasMaksKg,
        terisiKg,
        sisaKg: Number((kapasitasMaksKg - terisiKg).toFixed(2)),
      };
    });
  }

  res.json({ data: { warga, bankSampah, jenisSampah } });
}
