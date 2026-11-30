import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app';
import { toNumber, calcSubtotalPoin, formatDateOnly } from '../src/lib/format';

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
  } finally {
    server.close();
  }
});

// TODO untuk BE 1 & BE 2 setelah endpoint transaksi dan dashboard selesai:
test.todo('Positive case: DIAJUKAN -> DISETUJUI (terisiKg naik) -> SELESAI (saldoPoin naik)');
test.todo('Negative case rollback: kapasitas 1 item kurang membatalkan seluruh perubahan terisiKg');
test.todo('Negative case idempotency: approve/complete ganda dan transisi ilegal mengembalikan 409');
test.todo('Dashboard summary cocok dengan agregasi seluruh data terfilter lintas halaman');
