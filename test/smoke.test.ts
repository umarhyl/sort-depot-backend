import test from 'node:test';
import assert from 'node:assert/strict';
import { Request, Response } from 'express';
import app from '../src/app';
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

// TODO untuk BE 1 & BE 2 setelah endpoint transaksi dan dashboard selesai:
test.todo('Positive case: DIAJUKAN -> DISETUJUI (terisiKg naik) -> SELESAI (saldoPoin naik)');
test.todo('Negative case rollback: kapasitas 1 item kurang membatalkan seluruh perubahan terisiKg');
test.todo('Negative case idempotency: approve/complete ganda dan transisi ilegal mengembalikan 409');
test.todo('Dashboard summary cocok dengan agregasi seluruh data terfilter lintas halaman');
