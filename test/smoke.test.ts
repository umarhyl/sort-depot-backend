import './setup';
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
} from '../src/lib/request';
import { AppError } from '../src/middleware/errorHandler';

async function loginForTest(
  baseUrl: string,
  username: string,
  password: string
): Promise<{ token: string; cookie: string; user: { id: number; role: string; wargaId: number | null } }> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(res.status, 200);
  const cookie = res.headers.get('set-cookie') || '';
  const body = (await res.json()) as {
    data: { token: string; user: { id: number; role: string; wargaId: number | null } };
  };
  return { token: body.data.token, cookie, user: body.data.user };
}

function makeAuthFetch(token: string) {
  return (url: string, init: RequestInit = {}) =>
    fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...((init.headers as Record<string, string> | undefined) ?? {}),
      },
    });
}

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
        'Access-Control-Request-Headers': 'Content-Type',
      },
    });
    assert.equal(preflightRes.status, 204);
    assert.equal(preflightRes.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    const allowedHeaders = (preflightRes.headers.get('access-control-allow-headers') || '').toLowerCase();
    assert.ok(allowedHeaders.includes('content-type'));
  } finally {
    server.close();
  }
});

test('request helpers: validasi angka, tanggal, dan asyncHandler', async () => {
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

  assert.throws(() => parsePositiveNumber(0.004, 'beratKg'), AppError);
  assert.equal(parsePositiveNumber(0.29, 'beratKg'), 0.29);
  let caught: unknown = null;
  const boom = new Error('async boom');
  const wrapped = asyncHandler(async () => {
    throw boom;
  });
  await wrapped({} as Request, {} as Response, (err?: unknown) => {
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
  const { token: pengurusToken } = await loginForTest(baseUrl, 'pengurus@sortdepot.id', 'pengurus123');
  const apiFetch = makeAuthFetch(pengurusToken);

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
    const detailRes = await apiFetch(`${baseUrl}/api/setoran/${setoranDisetujui.id}`);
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
    const notFoundRes = await apiFetch(`${baseUrl}/api/setoran/999999`);
    assert.equal(notFoundRes.status, 404);

    // 3. POST ke bank nonaktif -> 400 VALIDATION_ERROR
    const inactiveRes = await apiFetch(`${baseUrl}/api/setoran`, {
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
    const dupItemRes = await apiFetch(`${baseUrl}/api/setoran`, {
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
    const createRes = await apiFetch(`${baseUrl}/api/setoran`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
    const dupSubmitRes = await apiFetch(`${baseUrl}/api/setoran`, {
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
    const updateRes = await apiFetch(`${baseUrl}/api/setoran/${createdId}`, {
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
    const putLockedRes = await apiFetch(`${baseUrl}/api/setoran/${setoranDisetujui.id}`, {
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

    const delLockedRes = await apiFetch(`${baseUrl}/api/setoran/${setoranDisetujui.id}`, {
      method: 'DELETE',
    });
    assert.equal(delLockedRes.status, 409);

    // 9. DELETE pada setoran DIAJUKAN -> 200 OK (membersihkan data uji)
    const deleteRes = await apiFetch(`${baseUrl}/api/setoran/${createdId}`, {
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
  const { token: pengurusToken } = await loginForTest(baseUrl, 'pengurus@sortdepot.id', 'pengurus123');
  const apiFetch = makeAuthFetch(pengurusToken);

  let bankId: number | null = null;
  let jenisId: number | null = null;
  let wargaId: number | null = null;

  try {
    // 1. Bank Sampah CRUD
    const bankCreate = await apiFetch(`${baseUrl}/api/bank-sampah`, {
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

    const bankToggle = await apiFetch(`${baseUrl}/api/bank-sampah/${bankId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aktif: false }),
    });
    assert.equal(bankToggle.status, 200);
    const bankToggledBody = (await bankToggle.json()) as { data: { aktif: boolean } };
    assert.equal(bankToggledBody.data.aktif, false);

    const bankList = await apiFetch(`${baseUrl}/api/bank-sampah?aktif=false`);
    assert.equal(bankList.status, 200);

    const bankDel = await apiFetch(`${baseUrl}/api/bank-sampah/${bankId}`, { method: 'DELETE' });
    assert.equal(bankDel.status, 200);
    bankId = null;

    // 2. Jenis Sampah CRUD
    const jenisCreate = await apiFetch(`${baseUrl}/api/jenis-sampah`, {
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

    const jenisUpdate = await apiFetch(`${baseUrl}/api/jenis-sampah/${jenisId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ poinPerKg: 350 }),
    });
    assert.equal(jenisUpdate.status, 200);

    const jenisDel = await apiFetch(`${baseUrl}/api/jenis-sampah/${jenisId}`, { method: 'DELETE' });
    assert.equal(jenisDel.status, 200);
    jenisId = null;

    // 3. Warga CRUD + proteksi saldoPoin + 409 RELATION_CONFLICT pada seed
    const wargaCreate = await apiFetch(`${baseUrl}/api/warga`, {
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

    const wargaUpdate = await apiFetch(`${baseUrl}/api/warga/${wargaId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nama: 'Warga Uji Updated', saldoPoin: 999999 }),
    });
    assert.equal(wargaUpdate.status, 200);
    const wargaUpdatedBody = (await wargaUpdate.json()) as { data: { nama: string; saldoPoin: number } };
    assert.equal(wargaUpdatedBody.data.nama, 'Warga Uji Updated');
    assert.equal(wargaUpdatedBody.data.saldoPoin, 0);

    const wargaDel = await apiFetch(`${baseUrl}/api/warga/${wargaId}`, { method: 'DELETE' });
    assert.equal(wargaDel.status, 200);
    wargaId = null;

    // Hapus warga seed yang punya setoran -> 409 RELATION_CONFLICT
    const seededWarga = await prisma.warga.findFirstOrThrow({
      where: { setoran: { some: {} } },
      select: { id: true },
    });
    const conflictDel = await apiFetch(`${baseUrl}/api/warga/${seededWarga.id}`, { method: 'DELETE' });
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

// BE-08: 4 Skenario Uji Wajib PRD
test('Positive case: DIAJUKAN -> DISETUJUI (terisiKg naik) -> SELESAI (saldoPoin naik)', async () => {
  const server = app.listen(0);
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Gagal mendapatkan port server pengujian.');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const { token: pengurusToken } = await loginForTest(baseUrl, 'pengurus@sortdepot.id', 'pengurus123');
  const apiFetch = makeAuthFetch(pengurusToken);

  const bank = await prisma.bankSampah.findFirstOrThrow({ where: { nama: 'Bank Sampah Sukolilo' } });
  const warga = await prisma.warga.findFirstOrThrow({ orderBy: { id: 'asc' } });
  const pet = await prisma.jenisSampah.findFirstOrThrow({ where: { nama: 'Botol Plastik PET' } });
  const kardus = await prisma.jenisSampah.findFirstOrThrow({ where: { nama: 'Kardus Bekas' } });

  const [kapPetBefore, kapKardusBefore] = await Promise.all([
    prisma.kapasitasBankSampah.findUniqueOrThrow({
      where: { bankSampahId_jenisSampahId: { bankSampahId: bank.id, jenisSampahId: pet.id } },
    }),
    prisma.kapasitasBankSampah.findUniqueOrThrow({
      where: { bankSampahId_jenisSampahId: { bankSampahId: bank.id, jenisSampahId: kardus.id } },
    }),
  ]);
  const saldoBefore = warga.saldoPoin;
  let createdId: number | null = null;

  try {
    const createRes = await apiFetch(`${baseUrl}/api/setoran`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        wargaId: warga.id,
        bankSampahId: bank.id,
        metode: 'ANTAR_SENDIRI',
        jadwalTanggal: '2026-12-28',
        items: [
          { jenisSampahId: pet.id, beratKg: 5 },
          { jenisSampahId: kardus.id, beratKg: 3 },
        ],
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      data: { id: number; status: string; totalBeratKg: number; totalPoin: number };
    };
    createdId = created.data.id;
    assert.equal(created.data.status, 'DIAJUKAN');
    assert.equal(created.data.totalBeratKg, 8);
    assert.equal(created.data.totalPoin, 2100);

    const approveRes = await apiFetch(`${baseUrl}/api/setoran/${createdId}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(approveRes.status, 200);
    const approved = (await approveRes.json()) as { data: { status: string } };
    assert.equal(approved.data.status, 'DISETUJUI');

    const [kapPetAfterApprove, kapKardusAfterApprove] = await Promise.all([
      prisma.kapasitasBankSampah.findUniqueOrThrow({ where: { id: kapPetBefore.id } }),
      prisma.kapasitasBankSampah.findUniqueOrThrow({ where: { id: kapKardusBefore.id } }),
    ]);
    assert.equal(Number(kapPetAfterApprove.terisiKg), Number(kapPetBefore.terisiKg) + 5);
    assert.equal(Number(kapKardusAfterApprove.terisiKg), Number(kapKardusBefore.terisiKg) + 3);

    const completeRes = await apiFetch(`${baseUrl}/api/setoran/${createdId}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(completeRes.status, 200);
    const completed = (await completeRes.json()) as {
      data: {
        status: string;
        warga: { saldoPoin: number };
        logSetoran: Array<{ aksi: string }>;
      };
    };
    assert.equal(completed.data.status, 'SELESAI');
    assert.equal(completed.data.warga.saldoPoin, saldoBefore + 2100);
    assert.deepEqual(
      completed.data.logSetoran.map((l) => l.aksi),
      ['CREATE', 'APPROVE', 'COMPLETE']
    );
  } finally {
    if (createdId !== null) {
      await prisma.setoran.deleteMany({ where: { id: createdId } });
    }
    await prisma.kapasitasBankSampah.update({
      where: { id: kapPetBefore.id },
      data: { terisiKg: kapPetBefore.terisiKg },
    });
    await prisma.kapasitasBankSampah.update({
      where: { id: kapKardusBefore.id },
      data: { terisiKg: kapKardusBefore.terisiKg },
    });
    await prisma.warga.update({
      where: { id: warga.id },
      data: { saldoPoin: saldoBefore },
    });
    await prisma.$disconnect();
    server.close();
  }
});

test('Negative case rollback: kapasitas 1 item kurang membatalkan seluruh perubahan terisiKg', async () => {
  const server = app.listen(0);
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Gagal mendapatkan port server pengujian.');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const { token: pengurusToken } = await loginForTest(baseUrl, 'pengurus@sortdepot.id', 'pengurus123');
  const apiFetch = makeAuthFetch(pengurusToken);

  try {
    const kandidat = await prisma.setoran.findUniqueOrThrow({
      where: { kodeSetoran: 'SD-20261130-016' },
      include: { detailSetoran: true, logSetoran: true },
    });
    const pet = await prisma.jenisSampah.findFirstOrThrow({ where: { nama: 'Botol Plastik PET' } });
    const kapPetBefore = await prisma.kapasitasBankSampah.findUniqueOrThrow({
      where: { bankSampahId_jenisSampahId: { bankSampahId: kandidat.bankSampahId, jenisSampahId: pet.id } },
    });

    const approveRes = await apiFetch(`${baseUrl}/api/setoran/${kandidat.id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(approveRes.status, 400);
    const errBody = (await approveRes.json()) as {
      error: { code: string; details: Array<{ namaJenis: string }> };
    };
    assert.equal(errBody.error.code, 'CAPACITY_EXCEEDED');
    assert.ok(errBody.error.details.length >= 1);

    const [kandidatAfter, kapPetAfter] = await Promise.all([
      prisma.setoran.findUniqueOrThrow({
        where: { id: kandidat.id },
        include: { logSetoran: true },
      }),
      prisma.kapasitasBankSampah.findUniqueOrThrow({ where: { id: kapPetBefore.id } }),
    ]);
    assert.equal(kandidatAfter.status, 'DIAJUKAN');
    assert.equal(Number(kapPetAfter.terisiKg), Number(kapPetBefore.terisiKg));
    assert.equal(kandidatAfter.logSetoran.length, kandidat.logSetoran.length);
  } finally {
    await prisma.$disconnect();
    server.close();
  }
});

test('Negative case idempotency: approve/complete ganda, transisi ilegal, race condition, cancel & angkut', async () => {
  const server = app.listen(0);
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Gagal mendapatkan port server pengujian.');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const { token: pengurusToken } = await loginForTest(baseUrl, 'pengurus@sortdepot.id', 'pengurus123');
  const apiFetch = makeAuthFetch(pengurusToken);

  const bank = await prisma.bankSampah.findFirstOrThrow({ where: { nama: 'Bank Sampah Sukolilo' } });
  const wargaList = await prisma.warga.findMany({ orderBy: { id: 'asc' }, take: 3 });
  const pet = await prisma.jenisSampah.findFirstOrThrow({ where: { nama: 'Botol Plastik PET' } });
  const jelantah = await prisma.jenisSampah.findFirstOrThrow({ where: { nama: 'Minyak Jelantah' } });

  const [kapPetBefore, kapJelantahBefore] = await Promise.all([
    prisma.kapasitasBankSampah.findUniqueOrThrow({
      where: { bankSampahId_jenisSampahId: { bankSampahId: bank.id, jenisSampahId: pet.id } },
    }),
    prisma.kapasitasBankSampah.findUniqueOrThrow({
      where: { bankSampahId_jenisSampahId: { bankSampahId: bank.id, jenisSampahId: jelantah.id } },
    }),
  ]);
  const saldo0Before = wargaList[0].saldoPoin;
  const createdIds: number[] = [];

  try {
    const postSetoran = async (wargaId: number, jadwalTanggal: string, jenisSampahId: number, beratKg: number) => {
      const res = await apiFetch(`${baseUrl}/api/setoran`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wargaId,
          bankSampahId: bank.id,
          metode: 'ANTAR_SENDIRI',
          jadwalTanggal,
          items: [{ jenisSampahId, beratKg }],
        }),
      });
      assert.equal(res.status, 201);
      const body = (await res.json()) as { data: { id: number } };
      createdIds.push(body.data.id);
      return body.data.id;
    };

    const submit = () => apiFetch(`${baseUrl}/api/setoran`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        wargaId: wargaList[0].id, bankSampahId: bank.id, metode: 'ANTAR_SENDIRI',
        jadwalTanggal: '2026-12-28', items: [{ jenisSampahId: pet.id, beratKg: 2 }],
      }),
    });
    const concurrent = await Promise.all([submit(), submit()]);
    assert.deepEqual(concurrent.map((res) => res.status).sort(), [201, 409]);
    for (const response of concurrent) {
      const result = await response.json();
      if (response.ok) createdIds.push(result.data.id);
      else assert.equal(result.error.code, 'DUPLICATE_SUBMISSION');
    }

    const s1 = await postSetoran(wargaList[0].id, '2026-12-29', pet.id, 1);

    // 1. Transisi ilegal: complete langsung dari DIAJUKAN -> 409
    const illegalComplete = await apiFetch(`${baseUrl}/api/setoran/${s1}/complete`, { method: 'POST' });
    assert.equal(illegalComplete.status, 409);

    // 2. Klik ganda paralel approve -> 1x 200, 1x 409
    const [app1, app2] = await Promise.all([
      apiFetch(`${baseUrl}/api/setoran/${s1}/approve`, { method: 'POST' }),
      apiFetch(`${baseUrl}/api/setoran/${s1}/approve`, { method: 'POST' }),
    ]);
    assert.deepEqual([app1.status, app2.status].sort(), [200, 409]);

    // 3. Klik ganda paralel complete -> 1x 200, 1x 409
    const [cmp1, cmp2] = await Promise.all([
      apiFetch(`${baseUrl}/api/setoran/${s1}/complete`, { method: 'POST' }),
      apiFetch(`${baseUrl}/api/setoran/${s1}/complete`, { method: 'POST' }),
    ]);
    assert.deepEqual([cmp1.status, cmp2.status].sort(), [200, 409]);

    const warga0After = await prisma.warga.findUniqueOrThrow({ where: { id: wargaList[0].id } });
    assert.equal(warga0After.saldoPoin, saldo0Before + pet.poinPerKg);

    // 4. Race condition lintas setoran: sisa jelantah = 4 kg, dua setoran masing-masing 3 kg di-approve paralel
    const [s2, s3] = await Promise.all([
      postSetoran(wargaList[1].id, '2026-12-29', jelantah.id, 3),
      postSetoran(wargaList[2].id, '2026-12-29', jelantah.id, 3),
    ]);
    const [race1, race2] = await Promise.all([
      apiFetch(`${baseUrl}/api/setoran/${s2}/approve`, { method: 'POST' }),
      apiFetch(`${baseUrl}/api/setoran/${s3}/approve`, { method: 'POST' }),
    ]);
    assert.deepEqual([race1.status, race2.status].sort(), [200, 400]);

    const winnerId = race1.status === 200 ? s2 : s3;

    // 5. Cancel setoran DISETUJUI -> terisiKg kembali berkurang
    const cancelRes = await apiFetch(`${baseUrl}/api/setoran/${winnerId}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ alasan: 'Uji pembatalan BE-08' }),
    });
    assert.equal(cancelRes.status, 200);
    const kapJelantahAfterCancel = await prisma.kapasitasBankSampah.findUniqueOrThrow({
      where: { id: kapJelantahBefore.id },
    });
    assert.equal(Number(kapJelantahAfterCancel.terisiKg), Number(kapJelantahBefore.terisiKg));

    // 6. Angkut gudang: input non-angka (boolean) & melebihi terisiKg -> 400 INVALID_AMOUNT; nilai valid -> 200
    const boolAngkut = await apiFetch(`${baseUrl}/api/kapasitas/${kapJelantahBefore.id}/angkut`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ beratAngkutKg: true }),
    });
    assert.equal(boolAngkut.status, 400);
    const boolAngkutBody = (await boolAngkut.json()) as { error: { code: string } };
    assert.equal(boolAngkutBody.error.code, 'INVALID_AMOUNT');

    const badAngkut = await apiFetch(`${baseUrl}/api/kapasitas/${kapJelantahBefore.id}/angkut`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ beratAngkutKg: 9999 }),
    });
    assert.equal(badAngkut.status, 400);

    const okAngkut = await apiFetch(`${baseUrl}/api/kapasitas/${kapJelantahBefore.id}/angkut`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ beratAngkutKg: 1 }),
    });
    assert.equal(okAngkut.status, 200);
    const angkutBody = (await okAngkut.json()) as { data: { terisiKg: number } };
    assert.equal(angkutBody.data.terisiKg, Number(kapJelantahBefore.terisiKg) - 1);

    // Reservasi tidak bisa diangkut meskipun seluruh gudang dipilih.
    const s4 = await postSetoran(wargaList[1].id, '2026-12-30', pet.id, 3);
    const approveS4 = await apiFetch(`${baseUrl}/api/setoran/${s4}/approve`, { method: 'POST' });
    assert.equal(approveS4.status, 200);
    const pickup = await apiFetch(`${baseUrl}/api/kapasitas/${kapPetBefore.id}/angkut`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ beratAngkutKg: Number(kapPetBefore.terisiKg) + 4 }),
    });
    assert.equal(pickup.status, 400);
    const cancelS4 = await apiFetch(`${baseUrl}/api/setoran/${s4}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ alasan: 'Uji pelepasan reservasi' }),
    });
    assert.equal(cancelS4.status, 200);
    const kapPetAfterCancel = await prisma.kapasitasBankSampah.findUniqueOrThrow({
      where: { id: kapPetBefore.id },
    });
    assert.equal(Number(kapPetAfterCancel.terisiKg), Number(kapPetBefore.terisiKg) + 1);
    assert.equal(Number(kapPetAfterCancel.reservasiKg), Number(kapPetBefore.reservasiKg));
  } finally {
    if (createdIds.length > 0) {
      await prisma.setoran.deleteMany({ where: { id: { in: createdIds } } });
    }
    await prisma.kapasitasBankSampah.update({
      where: { id: kapPetBefore.id },
      data: { terisiKg: kapPetBefore.terisiKg },
    });
    await prisma.kapasitasBankSampah.update({
      where: { id: kapJelantahBefore.id },
      data: { terisiKg: kapJelantahBefore.terisiKg },
    });
    await prisma.warga.update({
      where: { id: wargaList[0].id },
      data: { saldoPoin: saldo0Before },
    });
    await prisma.$disconnect();
    server.close();
  }
});

test('Dashboard summary cocok dengan agregasi seluruh data terfilter lintas halaman', async () => {
  const server = app.listen(0);
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Gagal mendapatkan port server pengujian.');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const { token: pengurusToken } = await loginForTest(baseUrl, 'pengurus@sortdepot.id', 'pengurus123');
  const apiFetch = makeAuthFetch(pengurusToken);

  try {
    const bank = await prisma.bankSampah.findFirstOrThrow({ where: { nama: 'Bank Sampah Sukolilo' } });

    const allItems: Array<{ status: string; totalBeratKg: number; totalPoin: number }> = [];
    let page = 1;
    let totalPages = 1;
    do {
      const res = await apiFetch(`${baseUrl}/api/setoran?bankSampahId=${bank.id}&limit=5&page=${page}`);
      assert.equal(res.status, 200);
      const body = (await res.json()) as {
        data: Array<{ status: string; totalBeratKg: number; totalPoin: number }>;
        meta: { totalPages: number };
      };
      allItems.push(...body.data);
      totalPages = body.meta.totalPages;
      page += 1;
    } while (page <= totalPages);

    const summaryRes = await apiFetch(`${baseUrl}/api/dashboard/summary?bankSampahId=${bank.id}`);
    assert.equal(summaryRes.status, 200);
    const summaryBody = (await summaryRes.json()) as {
      data: {
        ringkasan: { totalSetoran: number; totalBeratKg: number; totalPoin: number };
        perStatus: Array<{ status: string; jumlah: number }>;
      };
    };

    const expectedBerat = Number(allItems.reduce((sum, item) => sum + item.totalBeratKg, 0).toFixed(2));
    const expectedPoin = allItems.reduce((sum, item) => sum + item.totalPoin, 0);
    assert.equal(summaryBody.data.ringkasan.totalSetoran, allItems.length);
    assert.equal(summaryBody.data.ringkasan.totalBeratKg, expectedBerat);
    assert.equal(summaryBody.data.ringkasan.totalPoin, expectedPoin);

    const statusSum = summaryBody.data.perStatus.reduce((sum, row) => sum + row.jumlah, 0);
    assert.equal(statusSum, allItems.length);
  } finally {
    server.close();
  }
});

test('Auth & RBAC: login, register warga, 401/403 isolation, dan logout', async () => {
  const server = app.listen(0);
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Gagal mendapatkan port server pengujian.');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  let registeredUserId: number | null = null;
  let registeredWargaId: number | null = null;

  try {
    // 1. Unauthenticated -> 401
    const unauthRes = await fetch(`${baseUrl}/api/setoran`);
    assert.equal(unauthRes.status, 401);

    // 2. Wrong password -> 401
    const badLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'budi@sortdepot.id', password: 'wrong-password' }),
    });
    assert.equal(badLoginRes.status, 401);

    // 3. WARGA login -> 200 + Set-Cookie sd_token
    const wargaLogin = await loginForTest(baseUrl, 'budi@sortdepot.id', 'warga123');
    assert.equal(wargaLogin.user.role, 'WARGA');
    assert.match(wargaLogin.cookie, /sd_token=/);
    const wargaFetch = makeAuthFetch(wargaLogin.token);
    const meRes = await wargaFetch(`${baseUrl}/api/auth/me`);
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json() as { data: { user: { id: number; role: string; wargaId: number | null; warga: { id: number; saldoPoin: number } | null } } };
    assert.equal(meBody.data.user.id, wargaLogin.user.id);
    assert.equal(meBody.data.user.role, 'WARGA');
    assert.equal(meBody.data.user.warga?.id, wargaLogin.user.wargaId);
    assert.equal(typeof meBody.data.user.warga?.saldoPoin, 'number');

    const staffLogin = await loginForTest(baseUrl, 'pengurus@sortdepot.id', 'pengurus123');
    const staffMeRes = await makeAuthFetch(staffLogin.token)(`${baseUrl}/api/auth/me`);
    assert.equal(staffMeRes.status, 200);
    const staffMe = await staffMeRes.json() as { data: { user: { id: number; role: string; warga: unknown } } };
    assert.equal(staffMe.data.user.id, staffLogin.user.id);
    assert.equal(staffMe.data.user.role, 'PENGURUS');
    assert.equal(staffMe.data.user.warga, null);

    // 4. WARGA blocked 403 on staff endpoints
    const wargaListMasterRes = await wargaFetch(`${baseUrl}/api/warga`);
    assert.equal(wargaListMasterRes.status, 403);

    const bankCreateBlocked = await wargaFetch(`${baseUrl}/api/bank-sampah`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nama: 'Bank Illegal', kecamatan: 'Sukolilo', alamat: 'Jl. X' }),
    });
    assert.equal(bankCreateBlocked.status, 403);

    const pendingBudiOrAny = await prisma.setoran.findFirstOrThrow({ where: { status: 'DIAJUKAN' } });
    const approveBlocked = await wargaFetch(`${baseUrl}/api/setoran/${pendingBudiOrAny.id}/approve`, {
      method: 'POST',
    });
    assert.equal(approveBlocked.status, 403);

    // 5. WARGA blocked 403 on another citizen's setoran detail
    const otherCitizenSetoran = await prisma.setoran.findFirstOrThrow({
      where: { wargaId: { not: wargaLogin.user.wargaId! } },
    });
    const otherDetailRes = await wargaFetch(`${baseUrl}/api/setoran/${otherCitizenSetoran.id}`);
    assert.equal(otherDetailRes.status, 403);

    // 6. /api/options/setoran-form scoped to 1 warga for WARGA
    const optsRes = await wargaFetch(`${baseUrl}/api/options/setoran-form`);
    assert.equal(optsRes.status, 200);
    const optsBody = (await optsRes.json()) as { data: { warga: Array<{ id: number }> } };
    assert.equal(optsBody.data.warga.length, 1);
    assert.equal(optsBody.data.warga[0].id, wargaLogin.user.wargaId);

    // 7. POST /api/auth/register creates WARGA account
    const uniqueSuffix = Date.now();
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nama: 'Warga Baru Uji',
        noTelepon: `0899${String(uniqueSuffix).slice(-8)}`,
        alamat: 'Jl. Uji Registrasi No. 1',
        username: `warga.uji.${uniqueSuffix}@sortdepot.id`,
        password: 'password123',
      }),
    });
    assert.equal(regRes.status, 201);
    const regBody = (await regRes.json()) as {
      data: { user: { id: number; role: string; wargaId: number | null } };
    };
    assert.equal(regBody.data.user.role, 'WARGA');
    assert.ok(regBody.data.user.wargaId);
    registeredUserId = regBody.data.user.id;
    registeredWargaId = regBody.data.user.wargaId;

    // 8. Logout clears cookie
    const logoutRes = await wargaFetch(`${baseUrl}/api/auth/logout`, { method: 'POST' });
    assert.equal(logoutRes.status, 200);
    assert.equal((await wargaFetch(`${baseUrl}/api/auth/me`)).status, 401);
    assert.match(logoutRes.headers.get('set-cookie') || '', /sd_token=;/);
  } finally {
    if (registeredUserId) {
      await prisma.user.deleteMany({ where: { id: registeredUserId } }).catch(() => {});
    }
    if (registeredWargaId) {
      await prisma.warga.deleteMany({ where: { id: registeredWargaId } }).catch(() => {});
    }
    await prisma.$disconnect();
    server.close();
  }
});

test('Concurrent edit and approval reserve the committed weight', async () => {
  const { createSetoran, updateSetoran } = await import('../src/services/setoran.service');
  const { approveSetoran, cancelSetoran } = await import('../src/services/setoranTransaction.service');
  const slot = await prisma.kapasitasBankSampah.findFirstOrThrow({
    where: { bankSampah: { aktif: true }, kapasitasMaksKg: { gte: 100 } },
  });
  const warga = await prisma.warga.findFirstOrThrow();
  const input = {
    wargaId: warga.id,
    bankSampahId: slot.bankSampahId,
    metode: 'ANTAR_SENDIRI',
    jadwalTanggal: '2027-01-01',
    items: [{ jenisSampahId: slot.jenisSampahId, beratKg: 1 }],
  };
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const ticket = await createSetoran(input, 'Pengurus');
      try {
        const [approval, edit] = await Promise.allSettled([
          approveSetoran(ticket.id, 'Pengurus'),
          updateSetoran(ticket.id, {
            ...input, items: [{ jenisSampahId: slot.jenisSampahId, beratKg: 2 }],
          }, 'Pengurus'),
        ]);
        assert.equal(approval.status, 'fulfilled');
        if (edit.status === 'rejected') {
          assert.equal((edit.reason as AppError).code, 'INVALID_STATUS_TRANSITION');
        }
        const stored = await prisma.setoran.findUniqueOrThrow({ where: { id: ticket.id } });
        const capacity = await prisma.kapasitasBankSampah.findUniqueOrThrow({ where: { id: slot.id } });
        assert.equal(Number(capacity.terisiKg) - Number(slot.terisiKg), Number(stored.totalBeratKg));
        assert.equal(Number(capacity.reservasiKg) - Number(slot.reservasiKg), Number(stored.totalBeratKg));
        await cancelSetoran(ticket.id, 'Concurrent regression cleanup', 'Pengurus');
      } finally {
        await prisma.setoran.delete({ where: { id: ticket.id } });
      }
    }
  } finally {
    await prisma.kapasitasBankSampah.update({
      where: { id: slot.id }, data: { terisiKg: slot.terisiKg, reservasiKg: slot.reservasiKg },
    });
    await prisma.$disconnect();
  }
});
