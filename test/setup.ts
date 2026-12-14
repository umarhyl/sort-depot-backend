import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { after } from 'node:test';
import { PrismaClient } from '@prisma/client';

const url = new URL(process.env.TEST_DATABASE_URL || 'postgresql://localhost/');
if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.pathname.endsWith('_test')) {
  throw new Error('TEST_DATABASE_URL wajib menunjuk database PostgreSQL khusus berakhiran _test.');
}
const schema = 'test_' + randomBytes(12).toString('hex');
url.searchParams.set('schema', schema);
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DIRECT_URL = url.href;
process.env.AUTH_SECRET = randomBytes(32).toString('hex');
process.env.CORS_ORIGIN = 'http://localhost:5173';

after(async () => {
  const db = new PrismaClient();
  try {
    await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  } finally {
    await db.$disconnect();
  }
});

execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { stdio: 'inherit' });
execFileSync(process.execPath, [require.resolve('tsx/cli'), 'prisma/seed.ts'], { stdio: 'inherit' });
