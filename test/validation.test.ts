import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { parsePositiveInt } from '../src/lib/request';
import { AppError, errorHandler } from '../src/middleware/errorHandler';

test('integer input respects PostgreSQL integer limits', () => {
  assert.equal(parsePositiveInt('2147483647', 'id'), 2147483647);
  assert.throws(() => parsePositiveInt('2147483648', 'id'), AppError);
  assert.throws(() => parsePositiveInt('9007199254740992', 'id'), AppError);
});

test('malformed and oversized JSON receive client errors', async () => {
  const app = express();
  app.use(express.json({ limit: '1kb' }));
  app.post('/', (_req, res) => { res.sendStatus(200); });
  app.use(errorHandler);
  const server = app.listen(0);
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Server tidak tersedia.');
  try {
    for (const [body, status, code] of [
      ['{', 400, 'INVALID_JSON'],
      [JSON.stringify({ value: 'x'.repeat(2048) }), 413, 'PAYLOAD_TOO_LARGE'],
    ] as const) {
      const response = await fetch(`http://127.0.0.1:${address.port}/`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
      });
      assert.equal(response.status, status);
      assert.equal((await response.json() as { error: { code: string } }).error.code, code);
    }
  } finally {
    server.close();
  }
});
