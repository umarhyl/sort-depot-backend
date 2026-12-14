import 'dotenv/config';
import {
  BankSampah,
  JenisSampah,
  KategoriSampah,
  MetodeSetoran,
  Prisma,
  PrismaClient,
  StatusSetoran,
  Warga,
} from '@prisma/client';
import { calcSubtotalPoin } from '../src/lib/format';
import { hashPassword } from '../src/lib/auth';

const prisma = new PrismaClient();

interface SeedSetoranInput {
  kode: string;
  warga: string;
  bank: string;
  metode: MetodeSetoran;
  tanggal: string;
  status: StatusSetoran;
  catatan?: string | null;
  alasan?: string;
  items: Array<{ jenis: string; berat: number }>;
}

async function seed(prisma: Prisma.TransactionClient): Promise<void> {
  // 1. Jenis Sampah (6 kategori)
  const jenisData: Array<{ nama: string; kategori: KategoriSampah; poinPerKg: number }> = [
    { nama: 'Botol Plastik PET', kategori: 'PLASTIK', poinPerKg: 300 },
    { nama: 'Kardus Bekas', kategori: 'KERTAS', poinPerKg: 200 },
    { nama: 'Kaleng Aluminium', kategori: 'LOGAM', poinPerKg: 500 },
    { nama: 'Botol Kaca', kategori: 'KACA', poinPerKg: 150 },
    { nama: 'Minyak Jelantah', kategori: 'MINYAK_JELANTAH', poinPerKg: 400 },
    { nama: 'Kabel & Komponen Bekas', kategori: 'ELEKTRONIK', poinPerKg: 600 },
  ];

  const jenisMap: Record<string, JenisSampah> = {};
  for (const item of jenisData) {
    const saved = await prisma.jenisSampah.upsert({
      where: { nama: item.nama },
      update: {},
      create: item,
    });
    jenisMap[saved.nama] = saved;
  }

  // 2. Bank Sampah (3 aktif + 1 nonaktif untuk uji validasi bank tidak aktif)
  const bankData = [
    { nama: 'Bank Sampah Sukolilo', kecamatan: 'Sukolilo', alamat: 'Jl. Keputih Tegal No. 12', aktif: true },
    { nama: 'Bank Sampah Mulyorejo', kecamatan: 'Mulyorejo', alamat: 'Jl. Mulyosari Tengah No. 8', aktif: true },
    { nama: 'Bank Sampah Gubeng', kecamatan: 'Gubeng', alamat: 'Jl. Dharmawangsa No. 45', aktif: true },
    { nama: 'Bank Sampah Rungkut', kecamatan: 'Rungkut', alamat: 'Jl. Rungkut Asri No. 3', aktif: false },
  ];

  const bankMap: Record<string, BankSampah> = {};
  for (const item of bankData) {
    const saved = await prisma.bankSampah.upsert({
      where: { nama: item.nama },
      update: {},
      create: item,
    });
    bankMap[saved.nama] = saved;
  }

  // 3. Warga (5 penyetor)
  const wargaData = [
    { nama: 'Budi Santoso', noTelepon: '081234567001', alamat: 'Keputih Gang 3 No. 10' },
    { nama: 'Siti Aminah', noTelepon: '081234567002', alamat: 'Gebang Lor No. 22' },
    { nama: 'Ahmad Fauzi', noTelepon: '081234567003', alamat: 'Mulyosari Utara No. 5' },
    { nama: 'Dewi Lestari', noTelepon: '081234567004', alamat: 'Kertajaya Indah No. 14' },
    { nama: 'Rizky Pratama', noTelepon: '081234567005', alamat: 'Sutorejo Prima No. 7' },
  ];

  const wargaMap: Record<string, Warga> = {};
  for (const item of wargaData) {
    const saved = await prisma.warga.upsert({
      where: { noTelepon: item.noTelepon },
      update: {},
      create: item,
    });
    wargaMap[saved.noTelepon] = saved;
  }

  // 4. Matriks Kapasitas (M:N BankSampah <-> JenisSampah) untuk 3 bank aktif
  const defaultMaks: Record<string, number> = {
    'Botol Plastik PET': 100,
    'Kardus Bekas': 120,
    'Kaleng Aluminium': 60,
    'Botol Kaca': 80,
    'Minyak Jelantah': 30,
    'Kabel & Komponen Bekas': 40,
  };

  for (const bankName of ['Bank Sampah Sukolilo', 'Bank Sampah Mulyorejo', 'Bank Sampah Gubeng']) {
    for (const [jenisName, maksKg] of Object.entries(defaultMaks)) {
      // Khusus Sukolilo + Minyak Jelantah diset 20 kg agar setelah seed tersisa 4 kg (siap uji rollback)
      const kapasitasMaksKg =
        bankName === 'Bank Sampah Sukolilo' && jenisName === 'Minyak Jelantah' ? 20 : maksKg;

      await prisma.kapasitasBankSampah.upsert({
        where: {
          bankSampahId_jenisSampahId: {
            bankSampahId: bankMap[bankName].id,
            jenisSampahId: jenisMap[jenisName].id,
          },
        },
        update: {},
        create: {
          bankSampahId: bankMap[bankName].id,
          jenisSampahId: jenisMap[jenisName].id,
          kapasitasMaksKg,
          terisiKg: 0,
        },
      });
    }
  }

  // 4b. Akun Login Default (Pengurus & Warga) - selalu upsert sebelum cek setoran
  const demoUsers = [
    {
      username: 'pengurus@sortdepot.id',
      passwordHash: await hashPassword('pengurus123'),
      nama: 'Admin Pengurus Depot',
      role: 'PENGURUS' as const,
      wargaId: null,
    },
    {
      username: 'budi@sortdepot.id',
      passwordHash: await hashPassword('warga123'),
      nama: 'Budi Santoso',
      role: 'WARGA' as const,
      wargaId: wargaMap['081234567001'].id,
    },
    {
      username: 'siti@sortdepot.id',
      passwordHash: await hashPassword('warga123'),
      nama: 'Siti Aminah',
      role: 'WARGA' as const,
      wargaId: wargaMap['081234567002'].id,
    },
  ];

  for (const acc of demoUsers) {
    await prisma.user.upsert({
      where: { username: acc.username },
      update: {},
      create: acc,
    });
  }

  // 5. 20 Setoran lintas 5 status (idempotent: lewati jika sudah pernah di-seed)
  const existingSetoran = await prisma.setoran.count();
  if (existingSetoran > 0) {
    console.log(`Seed setoran dilewati (sudah ada ${existingSetoran} data setoran).`);
    return;
  }

  const seedSetoran: SeedSetoranInput[] = [
    // --- SELESAI (7) ---
    {
      kode: 'SD-20261110-001', warga: '081234567001', bank: 'Bank Sampah Sukolilo', metode: 'ANTAR_SENDIRI',
      tanggal: '2026-11-10', status: 'SELESAI', catatan: 'Botol sudah dilepas tutupnya',
      items: [{ jenis: 'Botol Plastik PET', berat: 5 }, { jenis: 'Minyak Jelantah', berat: 6 }],
    },
    {
      kode: 'SD-20261111-002', warga: '081234567002', bank: 'Bank Sampah Sukolilo', metode: 'JEMPUT',
      tanggal: '2026-11-11', status: 'SELESAI', catatan: 'Kardus kering dan rapi',
      items: [{ jenis: 'Kardus Bekas', berat: 8 }, { jenis: 'Minyak Jelantah', berat: 5 }],
    },
    {
      kode: 'SD-20261112-003', warga: '081234567003', bank: 'Bank Sampah Mulyorejo', metode: 'ANTAR_SENDIRI',
      tanggal: '2026-11-12', status: 'SELESAI', catatan: null,
      items: [{ jenis: 'Kaleng Aluminium', berat: 4.5 }, { jenis: 'Botol Plastik PET', berat: 6 }],
    },
    {
      kode: 'SD-20261113-004', warga: '081234567004', bank: 'Bank Sampah Gubeng', metode: 'JEMPUT',
      tanggal: '2026-11-13', status: 'SELESAI', catatan: 'Botol kaca utuh dalam krat',
      items: [{ jenis: 'Botol Kaca', berat: 10 }, { jenis: 'Kardus Bekas', berat: 7 }],
    },
    {
      kode: 'SD-20261114-005', warga: '081234567005', bank: 'Bank Sampah Mulyorejo', metode: 'ANTAR_SENDIRI',
      tanggal: '2026-11-14', status: 'SELESAI', catatan: 'Kabel charger dan adaptor lama',
      items: [{ jenis: 'Kabel & Komponen Bekas', berat: 3 }, { jenis: 'Kaleng Aluminium', berat: 2 }],
    },
    {
      kode: 'SD-20261115-006', warga: '081234567001', bank: 'Bank Sampah Gubeng', metode: 'ANTAR_SENDIRI',
      tanggal: '2026-11-15', status: 'SELESAI', catatan: null,
      items: [{ jenis: 'Botol Plastik PET', berat: 7.5 }, { jenis: 'Minyak Jelantah', berat: 4 }],
    },
    {
      kode: 'SD-20261116-007', warga: '081234567002', bank: 'Bank Sampah Sukolilo', metode: 'JEMPUT',
      tanggal: '2026-11-16', status: 'SELESAI', catatan: 'Setoran rutin mingguan',
      items: [{ jenis: 'Kardus Bekas', berat: 9 }, { jenis: 'Kaleng Aluminium', berat: 3 }],
    },

    // --- DISETUJUI (4) ---
    {
      kode: 'SD-20261120-008', warga: '081234567003', bank: 'Bank Sampah Sukolilo', metode: 'ANTAR_SENDIRI',
      tanggal: '2026-11-28', status: 'DISETUJUI', catatan: 'Diantar sore',
      // Menjadikan terisiKg Minyak Jelantah di Sukolilo = 6 + 5 + 5 = 16 kg (tersisa tepat 4 kg)
      items: [{ jenis: 'Kaleng Aluminium', berat: 4 }, { jenis: 'Minyak Jelantah', berat: 5 }],
    },
    {
      kode: 'SD-20261121-009', warga: '081234567004', bank: 'Bank Sampah Mulyorejo', metode: 'JEMPUT',
      tanggal: '2026-11-29', status: 'DISETUJUI', catatan: 'Jemput pagi',
      items: [{ jenis: 'Botol Plastik PET', berat: 8 }, { jenis: 'Kardus Bekas', berat: 6 }],
    },
    {
      kode: 'SD-20261122-010', warga: '081234567005', bank: 'Bank Sampah Gubeng', metode: 'ANTAR_SENDIRI',
      tanggal: '2026-11-30', status: 'DISETUJUI', catatan: null,
      items: [{ jenis: 'Botol Kaca', berat: 6 }, { jenis: 'Kabel & Komponen Bekas', berat: 2.5 }],
    },
    {
      kode: 'SD-20261123-011', warga: '081234567001', bank: 'Bank Sampah Mulyorejo', metode: 'JEMPUT',
      tanggal: '2026-12-01', status: 'DISETUJUI', catatan: 'Siap di depan pagar',
      items: [{ jenis: 'Minyak Jelantah', berat: 5 }, { jenis: 'Botol Plastik PET', berat: 4 }],
    },

    // --- DITOLAK (2) ---
    {
      kode: 'SD-20261118-012', warga: '081234567004', bank: 'Bank Sampah Sukolilo', metode: 'JEMPUT',
      tanggal: '2026-11-18', status: 'DITOLAK', alasan: 'Sampah masih tercampur organik basah',
      items: [{ jenis: 'Kardus Bekas', berat: 6 }],
    },
    {
      kode: 'SD-20261119-013', warga: '081234567005', bank: 'Bank Sampah Gubeng', metode: 'ANTAR_SENDIRI',
      tanggal: '2026-11-19', status: 'DITOLAK', alasan: 'Jadwal operasional tutup pada tanggal tersebut',
      items: [{ jenis: 'Botol Kaca', berat: 5 }],
    },

    // --- DIBATALKAN (2) ---
    {
      kode: 'SD-20261124-014', warga: '081234567002', bank: 'Bank Sampah Mulyorejo', metode: 'JEMPUT',
      tanggal: '2026-11-24', status: 'DIBATALKAN', alasan: 'Warga berhalangan saat kurir tiba',
      items: [{ jenis: 'Botol Plastik PET', berat: 5 }, { jenis: 'Kardus Bekas', berat: 4 }],
    },
    {
      kode: 'SD-20261125-015', warga: '081234567003', bank: 'Bank Sampah Gubeng', metode: 'ANTAR_SENDIRI',
      tanggal: '2026-11-25', status: 'DIBATALKAN', alasan: 'Pemohon membatalkan jadwal',
      items: [{ jenis: 'Kaleng Aluminium', berat: 3 }],
    },

    // --- DIAJUKAN (5) ---
    {
      // Siap dipakai uji NEGATIVE CASE ROLLBACK: PET 4 kg cukup, Minyak Jelantah 10 kg > sisa 4 kg
      kode: 'SD-20261130-016', warga: '081234567005', bank: 'Bank Sampah Sukolilo', metode: 'JEMPUT',
      tanggal: '2026-12-02', status: 'DIAJUKAN', catatan: 'Kandidat uji rollback kapasitas jelantah',
      items: [{ jenis: 'Botol Plastik PET', berat: 4 }, { jenis: 'Minyak Jelantah', berat: 10 }],
    },
    {
      // Siap dipakai uji POSITIVE CASE: kedua item muat di Sukolilo
      kode: 'SD-20261130-017', warga: '081234567001', bank: 'Bank Sampah Sukolilo', metode: 'ANTAR_SENDIRI',
      tanggal: '2026-12-03', status: 'DIAJUKAN', catatan: 'Kandidat uji alur berhasil',
      items: [{ jenis: 'Botol Plastik PET', berat: 5 }, { jenis: 'Kardus Bekas', berat: 3 }],
    },
    {
      kode: 'SD-20261130-018', warga: '081234567002', bank: 'Bank Sampah Mulyorejo', metode: 'JEMPUT',
      tanggal: '2026-12-04', status: 'DIAJUKAN', catatan: 'Kardus pindahan rumah',
      items: [{ jenis: 'Kardus Bekas', berat: 12 }, { jenis: 'Botol Kaca', berat: 4 }],
    },
    {
      kode: 'SD-20261130-019', warga: '081234567003', bank: 'Bank Sampah Gubeng', metode: 'ANTAR_SENDIRI',
      tanggal: '2026-12-05', status: 'DIAJUKAN', catatan: null,
      items: [{ jenis: 'Kabel & Komponen Bekas', berat: 2 }, { jenis: 'Kaleng Aluminium', berat: 3.5 }],
    },
    {
      kode: 'SD-20261130-020', warga: '081234567004', bank: 'Bank Sampah Sukolilo', metode: 'ANTAR_SENDIRI',
      tanggal: '2026-12-06', status: 'DIAJUKAN', catatan: 'Botol kaca bersih',
      items: [{ jenis: 'Botol Kaca', berat: 7 }, { jenis: 'Botol Plastik PET', berat: 3.5 }],
    },
  ];

  const terisiDelta = new Map<string, number>();
  const reserved = new Map<string, number>();
  const poinDelta = new Map<number, number>();

  for (const s of seedSetoran) {
    const warga = wargaMap[s.warga];
    const bank = bankMap[s.bank];

    const detailRows = s.items.map((item) => {
      const jenis = jenisMap[item.jenis];
      const subtotalPoin = calcSubtotalPoin(item.berat, jenis.poinPerKg);
      return {
        jenisSampahId: jenis.id,
        beratKg: item.berat,
        poinPerKgSnapshot: jenis.poinPerKg,
        subtotalPoin,
      };
    });

    const totalBeratKg = detailRows.reduce((sum, d) => sum + d.beratKg, 0);
    const totalPoin = detailRows.reduce((sum, d) => sum + d.subtotalPoin, 0);

    const logs: Array<{
      statusSebelumnya: StatusSetoran | null;
      statusBaru: StatusSetoran;
      aksi: string;
      aktor: string;
      keterangan: string | null;
    }> = [
      { statusSebelumnya: null, statusBaru: 'DIAJUKAN', aksi: 'CREATE', aktor: 'Warga', keterangan: 'Pengajuan setoran dibuat' },
    ];
    if (s.status === 'DISETUJUI' || s.status === 'SELESAI' || s.status === 'DIBATALKAN') {
      logs.push({ statusSebelumnya: 'DIAJUKAN', statusBaru: 'DISETUJUI', aksi: 'APPROVE', aktor: 'Pengurus', keterangan: 'Kapasitas mencukupi, setoran disetujui' });
    }
    if (s.status === 'SELESAI') {
      logs.push({ statusSebelumnya: 'DISETUJUI', statusBaru: 'SELESAI', aksi: 'COMPLETE', aktor: 'Pengurus', keterangan: `Sampah diterima, +${totalPoin} poin untuk warga` });
    }
    if (s.status === 'DITOLAK') {
      logs.push({ statusSebelumnya: 'DIAJUKAN', statusBaru: 'DITOLAK', aksi: 'REJECT', aktor: 'Pengurus', keterangan: s.alasan ?? null });
    }
    if (s.status === 'DIBATALKAN') {
      logs.push({ statusSebelumnya: 'DISETUJUI', statusBaru: 'DIBATALKAN', aksi: 'CANCEL', aktor: 'Pengurus', keterangan: s.alasan ?? null });
    }

    await prisma.setoran.create({
      data: {
        kodeSetoran: s.kode,
        wargaId: warga.id,
        bankSampahId: bank.id,
        metode: s.metode,
        jadwalTanggal: new Date(`${s.tanggal}T00:00:00.000Z`),
        status: s.status,
        totalBeratKg,
        totalPoin,
        catatan: s.catatan ?? null,
        alasanStatus: s.alasan ?? null,
        detailSetoran: { create: detailRows },
        logSetoran: { create: logs },
      },
    });

    if (s.status === 'DISETUJUI' || s.status === 'SELESAI') {
      for (const d of detailRows) {
        const key = `${bank.id}:${d.jenisSampahId}`;
        if (s.status === 'DISETUJUI') {
          reserved.set(key, (reserved.get(key) ?? 0) + d.beratKg);
        }
        terisiDelta.set(key, (terisiDelta.get(key) ?? 0) + d.beratKg);
      }
    }
    if (s.status === 'SELESAI') {
      poinDelta.set(warga.id, (poinDelta.get(warga.id) ?? 0) + totalPoin);
    }
  }

  for (const [key, totalKg] of terisiDelta.entries()) {
    const [bankSampahId, jenisSampahId] = key.split(':').map(Number);
    await prisma.kapasitasBankSampah.update({
      where: { bankSampahId_jenisSampahId: { bankSampahId, jenisSampahId } },
      data: { terisiKg: totalKg, reservasiKg: reserved.get(key) ?? 0 },
    });
  }

  for (const [wargaId, totalPoin] of poinDelta.entries()) {
    await prisma.warga.update({
      where: { id: wargaId },
      data: { saldoPoin: totalPoin },
    });
  }

  console.log('Seed lengkap Sort Depot selesai: 6 jenis, 4 bank, 5 warga, 18 kapasitas, 20 setoran.');
}

const databaseName = decodeURIComponent(new URL(process.env.DATABASE_URL!).pathname.slice(1));
if (process.env.NODE_ENV === 'production' ||
    (!/_(demo|test)$/.test(databaseName) && process.env.SEED_DATABASE_CONFIRM !== databaseName)) {
  throw new Error('Seed hanya untuk database demo/tes atau database yang namanya dikonfirmasi lewat SEED_DATABASE_CONFIRM, dan tidak untuk produksi.');
}

prisma.$transaction(seed, { timeout: 300_000 })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
