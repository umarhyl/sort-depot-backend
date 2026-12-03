import test from 'node:test';
import assert from 'node:assert/strict';
import { Request, Response } from 'express';
import app from '../src/app';
import prisma from '../src/lib/prisma';
import { toNumber, calcSubtotalPoin, formatDateOnly } from '../src/lib/format';
import {
  asyncHandler,
  parseDateOnly,
  parsePositiveInt,
  parsePositiveNumber,
  resolveAktor,
} from '../src/lib/request';
import { AppError } from '../src/middleware/errorHandler';

test('format helpers: pembulatan poin dan konversi Decimal konsisten', () => {
  assert.equal(calcSubtotalPoin(5, 300), 1500);
  assert.equal(calcSubtotalPoin('1.25', 150), 188);
  assert.equal(toNumber('12.50'), 12.5);
  assert.equal(toNumber(null), 0);
  assert.equal(formatDateOnly(new Date('2026-12-03T00:00:00.000Z')), '2026-12-03');
});

test('HTTP smoke: /api/health mengembalikan 200 dan route tidak dikenal mengembalikan 404 JSON', async () => {
  const server = app.listen(0);
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Gagal mendapatkan port server pengujian.');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthBody = (await healthRes.json()) as { data: { status: string } };
    assert.equal(healthBody.data.status, 'ok');

    const notFoundRes = await fetch(`${baseUrl}/api/tidak-ada`);
    assert.equal(notFoundRes.status, 404);
    const notFoundBody = (await notFoundRes.json()) as { error: { code: string } };
    assert.equal(notFoundBody.error.code, 'ROUTE_NOT_FOUND');

    const preflightRes = await fetch(`${baseUrl}/api/health`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Content-Type, X-Actor-Role',
      },
    });
    assert.equal(preflightRes.status, 204);
    assert.equal(preflightRes.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    const allowedHeaders = (preflightRes.headers.get('access-control-allow-headers') || '').toLowerCase();
    assert.ok(allowedHeaders.includes('x-actor-role'));
    assert.ok(allowedHeaders.includes('content-type'));
  } finally {
    server.close();
  }
});

test('request helpers: validasi angka, tanggal, aktor, dan asyncHandler', async () => {
  assert.equal(parsePositiveInt('5', 'id'), 5);
  assert.throws(() => parsePositiveInt('0', 'id'), AppError);
  assert.throws(() => parsePositiveInt('1.5', 'id'), AppError);
  assert.throws(() => parsePositiveInt('', 'id'), AppError);

  assert.equal(parsePositiveNumber('2.5', 'beratKg'), 2.5);
  assert.throws(() => parsePositiveNumber(0, 'beratKg'), AppError);
  assert.throws(() => parsePositiveNumber('abc', 'beratKg'), AppError);

  const parsedDate = parseDateOnly('2026-12-03', 'jadwalTanggal');
  assert.equal(parsedDate.toISOString(), '2026-12-03T00:00:00.000Z');
  assert.throws(() => parseDateOnly('2026-02-30', 'jadwalTanggal'), AppError);
  assert.throws(() => parseDateOnly('03-12-2026', 'jadwalTanggal'), AppError);

  const mockReq = (body: Record<string, unknown>, headerVal?: string) =>
    ({
      body,
      header: (name: string) => (name.toLowerCase() === 'x-actor-role' ? headerVal : undefined),
    }) as unknown as Request;

  assert.equal(resolveAktor(mockReq({ aktor: 'warga' }), 'Pengurus'), 'Warga');
  assert.equal(resolveAktor(mockReq({}, 'PENGURUS'), 'Warga'), 'Pengurus');
  assert.equal(resolveAktor(mockReq({}, 'unknown'), 'Pengurus'), 'Pengurus');

  let caught: unknown = null;
  const boom = new Error('async boom');
  const wrapped = asyncHandler(async () => {
    throw boom;
  });
  await wrapped(mockReq({}), {} as Response, (err?: unknown) => {
    caught = err;
  });
  assert.equal(caught, boom);
});

test('BE-02: CRUD pengajuan setoran (GET :id, POST, PUT, DELETE) dan seluruh guard validasi', async () => {
  const server = app.listen(0);
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Gagal mendapatkan port server pengujian.');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const [warga, bankAktif, bankNonaktif, jenisList, setoranDisetujui] = await Promise.all([
    prisma.warga.findFirstOrThrow({ orderBy: { id: 'asc' } }),
    prisma.bankSampah.findFirstOrThrow({ where: { aktif: true }, orderBy: { id: 'asc' } }),
    prisma.bankSampah.findFirstOrThrow({ where: { aktif: false } }),
    prisma.jenisSampah.findMany({ orderBy: { id: 'asc' }, take: 2 }),
    prisma.setoran.findFirstOrThrow({ where: { status: 'DISETUJUI' }, select: { id: true } }),
  ]);

  let createdId: number | null = null;

  try {
    // 1. GET /api/setoran/:id pada seed DISETUJUI
    const detailRes = await fetch(`${baseUrl}/api/setoran/${setoranDisetujui.id}`);
    assert.equal(detailRes.status, 200);
    const detailBody = (await detailRes.json()) as {
      data: {
        totalBeratKg: number;
        jadwalTanggal: string;
        detailSetoran: Array<{ sisaKapasitasKg: number; beratKg: number }>;
      };
    };
    assert.equal(typeof detailBody.data.totalBeratKg, 'number');
    assert.match(detailBody.data.jadwalTanggal, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(typeof detailBody.data.detailSetoran[0]?.sisaKapasitasKg, 'number');

    // 2. GET /api/setoran/999999 -> 404
    const notFoundRes = await fetch(`${baseUrl}/api/setoran/999999`);
    assert.equal(notFoundRes.status, 404);

    // 3. POST ke bank nonaktif -> 400 VALIDATION_ERROR
    const inactiveRes = await fetch(`${baseUrl}/api/setoran`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        wargaId: warga.id,
        bankSampahId: bankNonaktif.id,
        metode: 'ANTAR_SENDIRI',
        jadwalTanggal: '2026-12-20',
        items: [{ jenisSampahId: jenisList[0].id, beratKg: 2 }],
      }),
    });
    assert.equal(inactiveRes.status, 400);

    // 4. POST dengan jenisSampahId duplikat -> 400 VALIDATION_ERROR
    const dupItemRes = await fetch(`${baseUrl}/api/setoran`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        wargaId: warga.id,
        bankSampahId: bankAktif.id,
        metode: 'ANTAR_SENDIRI',
        jadwalTanggal: '2026-12-20',
        items: [
          { jenisSampahId: jenisList[0].id, beratKg: 2 },
          { jenisSampahId: jenisList[0].id, beratKg: 3 },
        ],
      }),
    });
    assert.equal(dupItemRes.status, 400);

    // 5. POST valid -> 201 Created
    const createRes = await fetch(`${baseUrl}/api/setoran`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Actor-Role': 'Warga' },
      body: JSON.stringify({
        wargaId: warga.id,
        bankSampahId: bankAktif.id,
        metode: 'ANTAR_SENDIRI',
        jadwalTanggal: '2026-12-25',
        catatan: 'Uji BE-02',
        items: [
          { jenisSampahId: jenisList[0].id, beratKg: 2 },
          { jenisSampahId: jenisList[1].id, beratKg: 3 },
        ],
      }),
    });
    assert.equal(createRes.status, 201);
    const createdBody = (await createRes.json()) as {
      data: { id: number; status: string; totalBeratKg: number; logSetoran: Array<{ aksi: string }> };
    };
    createdId = createdBody.data.id;
    assert.equal(createdBody.data.status, 'DIAJUKAN');
    assert.equal(createdBody.data.totalBeratKg, 5);
    assert.equal(createdBody.data.logSetoran[0]?.aksi, 'CREATE');

    // 6. POST duplikat DIAJUKAN pada warga + bank + tanggal sama -> 409 DUPLICATE_SUBMISSION
    const dupSubmitRes = await fetch(`${baseUrl}/api/setoran`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        wargaId: warga.id,
        bankSampahId: bankAktif.id,
        metode: 'JEMPUT',
        jadwalTanggal: '2026-12-25',
        items: [{ jenisSampahId: jenisList[0].id, beratKg: 1 }],
      }),
    });
    assert.equal(dupSubmitRes.status, 409);
    const dupSubmitBody = (await dupSubmitRes.json()) as { error: { code: string } };
    assert.equal(dupSubmitBody.error.code, 'DUPLICATE_SUBMISSION');

    // 7. PUT pada setoran DIAJUKAN -> 200 OK
    const updateRes = await fetch(`${baseUrl}/api/setoran/${createdId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        wargaId: warga.id,
        bankSampahId: bankAktif.id,
        metode: 'JEMPUT',
        jadwalTanggal: '2026-12-26',
        catatan: 'Diubah',
        items: [{ jenisSampahId: jenisList[0].id, beratKg: 4 }],
      }),
    });
    assert.equal(updateRes.status, 200);
    const updatedBody = (await updateRes.json()) as {
      data: { totalBeratKg: number; logSetoran: Array<{ aksi: string }> };
    };
    assert.equal(updatedBody.data.totalBeratKg, 4);
    assert.equal(updatedBody.data.logSetoran.at(-1)?.aksi, 'UPDATE');

    // 8. PUT dan DELETE pada setoran DISETUJUI -> 409 INVALID_STATUS_TRANSITION
    const putLockedRes = await fetch(`${baseUrl}/api/setoran/${setoranDisetujui.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        wargaId: warga.id,
        bankSampahId: bankAktif.id,
        metode: 'ANTAR_SENDIRI',
        jadwalTanggal: '2026-12-27',
        items: [{ jenisSampahId: jenisList[0].id, beratKg: 1 }],
      }),
    });
    assert.equal(putLockedRes.status, 409);

    const delLockedRes = await fetch(`${baseUrl}/api/setoran/${setoranDisetujui.id}`, {
      method: 'DELETE',
    });
    assert.equal(delLockedRes.status, 409);

    // 9. DELETE pada setoran DIAJUKAN -> 200 OK (membersihkan data uji)
    const deleteRes = await fetch(`${baseUrl}/api/setoran/${createdId}`, {
      method: 'DELETE',
    });
    assert.equal(deleteRes.status, 200);
    createdId = null;
  } finally {
    if (createdId !== null) {
      await prisma.setoran.deleteMany({ where: { id: createdId } });
    }
    await prisma.$disconnect();
    server.close();
  }
});

test('BE-03: CRUD master data (bank-sampah, jenis-sampah, warga) dan proteksi saldoPoin/relasi', async () => {
  const server = app.listen(0);
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Gagal mendapatkan port server pengujian.');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  let bankId: number | null = null;
  let jenisId: number | null = null;
  let wargaId: number | null = null;

  try {
    // 1. Bank Sampah CRUD
    const bankCreate = await fetch(`${baseUrl}/api/bank-sampah`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nama: 'Bank Sampah Uji BE-03',
        kecamatan: 'Sukolilo',
        alamat: 'Jl. Uji No. 1',
      }),
    });
    assert.equal(bankCreate.status, 201);
    const bankCreatedBody = (await bankCreate.json()) as { data: { id: number; aktif: boolean } };
    bankId = bankCreatedBody.data.id;
    assert.equal(bankCreatedBody.data.aktif, true);

    const bankToggle = await fetch(`${baseUrl}/api/bank-sampah/${bankId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aktif: false }),
    });
    assert.equal(bankToggle.status, 200);
    const bankToggledBody = (await bankToggle.json()) as { data: { aktif: boolean } };
    assert.equal(bankToggledBody.data.aktif, false);

    const bankList = await fetch(`${baseUrl}/api/bank-sampah?aktif=false`);
    assert.equal(bankList.status, 200);

    const bankDel = await fetch(`${baseUrl}/api/bank-sampah/${bankId}`, { method: 'DELETE' });
    assert.equal(bankDel.status, 200);
    bankId = null;

    // 2. Jenis Sampah CRUD
    const jenisCreate = await fetch(`${baseUrl}/api/jenis-sampah`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nama: 'Kertas Uji BE-03',
        kategori: 'KERTAS',
        poinPerKg: 250,
      }),
    });
    assert.equal(jenisCreate.status, 201);
    const jenisCreatedBody = (await jenisCreate.json()) as { data: { id: number; poinPerKg: number } };
    jenisId = jenisCreatedBody.data.id;
    assert.equal(jenisCreatedBody.data.poinPerKg, 250);

    const jenisUpdate = await fetch(`${baseUrl}/api/jenis-sampah/${jenisId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ poinPerKg: 350 }),
    });
    assert.equal(jenisUpdate.status, 200);

    const jenisDel = await fetch(`${baseUrl}/api/jenis-sampah/${jenisId}`, { method: 'DELETE' });
    assert.equal(jenisDel.status, 200);
    jenisId = null;

    // 3. Warga CRUD + proteksi saldoPoin + 409 RELATION_CONFLICT pada seed
    const wargaCreate = await fetch(`${baseUrl}/api/warga`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nama: 'Warga Uji BE-03',
        noTelepon: '089999999003',
        alamat: 'Jl. Warga Uji No. 3',
        saldoPoin: 999999,
      }),
    });
    assert.equal(wargaCreate.status, 201);
    const wargaCreatedBody = (await wargaCreate.json()) as { data: { id: number; saldoPoin: number } };
    wargaId = wargaCreatedBody.data.id;
    assert.equal(wargaCreatedBody.data.saldoPoin, 0);

    const wargaUpdate = await fetch(`${baseUrl}/api/warga/${wargaId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nama: 'Warga Uji Updated', saldoPoin: 999999 }),
    });
    assert.equal(wargaUpdate.status, 200);
    const wargaUpdatedBody = (await wargaUpdate.json()) as { data: { nama: string; saldoPoin: number } };
    assert.equal(wargaUpdatedBody.data.nama, 'Warga Uji Updated');
    assert.equal(wargaUpdatedBody.data.saldoPoin, 0);

    const wargaDel = await fetch(`${baseUrl}/api/warga/${wargaId}`, { method: 'DELETE' });
    assert.equal(wargaDel.status, 200);
    wargaId = null;

    // Hapus warga seed yang punya setoran -> 409 RELATION_CONFLICT
    const seededWarga = await prisma.warga.findFirstOrThrow({
      where: { setoran: { some: {} } },
      select: { id: true },
    });
    const conflictDel = await fetch(`${baseUrl}/api/warga/${seededWarga.id}`, { method: 'DELETE' });
    assert.equal(conflictDel.status, 409);
    const conflictBody = (await conflictDel.json()) as { error: { code: string } };
    assert.equal(conflictBody.error.code, 'RELATION_CONFLICT');
  } finally {
    if (bankId !== null) await prisma.bankSampah.deleteMany({ where: { id: bankId } });
    if (jenisId !== null) await prisma.jenisSampah.deleteMany({ where: { id: jenisId } });
    if (wargaId !== null) await prisma.warga.deleteMany({ where: { id: wargaId } });
    await prisma.$disconnect();
    server.close();
  }
});

// TODO untuk BE 1 & BE 2 setelah endpoint transaksi dan dashboard selesai:
test.todo('Positive case: DIAJUKAN -> DISETUJUI (terisiKg naik) -> SELESAI (saldoPoin naik)');
test.todo('Negative case rollback: kapasitas 1 item kurang membatalkan seluruh perubahan terisiKg');
test.todo('Negative case idempotency: approve/complete ganda dan transisi ilegal mengembalikan 409');
test.todo('Dashboard summary cocok dengan agregasi seluruh data terfilter lintas halaman');
