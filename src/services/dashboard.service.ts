import { KategoriSampah, StatusSetoran } from '@prisma/client';
import prisma from '../lib/prisma';
import { toNumber } from '../lib/format';
import { buildSetoranWhere, SetoranListQuery } from '../lib/setoranFilter';

const ALL_STATUS: StatusSetoran[] = ['DIAJUKAN', 'DISETUJUI', 'SELESAI', 'DITOLAK', 'DIBATALKAN'];
const ALL_KATEGORI: KategoriSampah[] = [
  'PLASTIK',
  'KERTAS',
  'LOGAM',
  'KACA',
  'MINYAK_JELANTAH',
  'ELEKTRONIK',
];

/**
 * Agregasi dashboard atas seluruh data terfilter lintas halaman (BE-05).
 * Filter 100% konsisten dengan GET /api/setoran karena memakai buildSetoranWhere.
 */
export async function getDashboardSummary(query: SetoranListQuery, scopedWargaId?: number) {
  const where = buildSetoranWhere(query);
  if (scopedWargaId !== undefined) {
    where.wargaId = scopedWargaId;
  }

  const filterBankSampahId =
    typeof where.bankSampahId === 'number' ? where.bankSampahId : undefined;

  const [setoranRows, perStatusRaw, perKategoriRaw, kapasitasRows] = await Promise.all([
    prisma.setoran.findMany({
      where,
      select: { totalBeratKg: true, totalPoin: true, status: true },
    }),
    prisma.setoran.groupBy({
      by: ['status'],
      where,
      _count: { _all: true },
      _sum: { totalBeratKg: true },
    }),
    prisma.detailSetoran.findMany({
      where: { setoran: where },
      select: {
        beratKg: true,
        subtotalPoin: true,
        jenisSampah: { select: { kategori: true } },
      },
    }),
    prisma.kapasitasBankSampah.findMany({
      where: filterBankSampahId !== undefined
        ? { bankSampahId: filterBankSampahId }
        : { bankSampah: { aktif: true } },
      include: {
        bankSampah: { select: { nama: true, aktif: true } },
        jenisSampah: { select: { nama: true, kategori: true } },
      },
    }),
  ]);

  const totalSetoran = setoranRows.length;
  const totalBeratKg = Number(setoranRows.reduce((sum, s) => sum + toNumber(s.totalBeratKg), 0).toFixed(2));
  const totalPoin = setoranRows.reduce((sum, s) => sum + s.totalPoin, 0);
  const menungguVerifikasi = setoranRows.filter((s) => s.status === 'DIAJUKAN').length;

  const perStatusMap = new Map<StatusSetoran, { jumlah: number; totalBeratKg: number }>();
  for (const row of perStatusRaw) {
    perStatusMap.set(row.status, {
      jumlah: row._count._all,
      totalBeratKg: Number(toNumber(row._sum.totalBeratKg).toFixed(2)),
    });
  }
  const perStatus = ALL_STATUS.map((status) => {
    const found = perStatusMap.get(status);
    return {
      status,
      jumlah: found?.jumlah ?? 0,
      totalBeratKg: found?.totalBeratKg ?? 0,
    };
  });

  const perKategoriMap = new Map<KategoriSampah, { totalBeratKg: number; totalPoin: number }>();
  for (const row of perKategoriRaw) {
    const kategori = row.jenisSampah.kategori;
    const acc = perKategoriMap.get(kategori) ?? { totalBeratKg: 0, totalPoin: 0 };
    acc.totalBeratKg += toNumber(row.beratKg);
    acc.totalPoin += row.subtotalPoin;
    perKategoriMap.set(kategori, acc);
  }
  const perKategori = ALL_KATEGORI.map((kategori) => {
    const found = perKategoriMap.get(kategori);
    return {
      kategori,
      totalBeratKg: Number((found?.totalBeratKg ?? 0).toFixed(2)),
      totalPoin: found?.totalPoin ?? 0,
    };
  }).filter((row) => row.totalBeratKg > 0 || row.totalPoin > 0);

  const kapasitasBank = kapasitasRows
    .map((row) => {
      const kapasitasMaksKg = toNumber(row.kapasitasMaksKg);
      const terisiKg = toNumber(row.terisiKg);
      return {
        id: row.id,
        bankSampahId: row.bankSampahId,
        namaBank: row.bankSampah.nama,
        jenisSampahId: row.jenisSampahId,
        namaJenis: row.jenisSampah.nama,
        kategori: row.jenisSampah.kategori,
        kapasitasMaksKg,
        terisiKg,
        sisaKg: Number((kapasitasMaksKg - terisiKg).toFixed(2)),
        persenTerisi: kapasitasMaksKg > 0 ? Math.round((terisiKg / kapasitasMaksKg) * 100) : 0,
      };
    })
    .sort((a, b) => b.persenTerisi - a.persenTerisi || a.namaBank.localeCompare(b.namaBank));

  return {
    ringkasan: {
      totalSetoran,
      totalBeratKg,
      totalPoin,
      menungguVerifikasi,
    },
    perStatus,
    perKategori,
    kapasitasBank,
    updatedAt: new Date().toISOString(),
  };
}
