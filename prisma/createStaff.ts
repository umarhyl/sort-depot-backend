import 'dotenv/config';
import { hashPassword } from '../src/lib/auth';
import prisma from '../src/lib/prisma';

async function main() {
  const username = process.env.STAFF_USERNAME?.trim().toLowerCase();
  const password = process.env.STAFF_PASSWORD?.trim();
  if (!username || username.length < 3 || !password || password.length < 16) {
    throw new Error('Isi STAFF_USERNAME (minimal 3 karakter) dan STAFF_PASSWORD (minimal 16 karakter).');
  }
  await prisma.user.create({
    data: { username, nama: username, role: 'PENGURUS', passwordHash: await hashPassword(password) },
  });
}

main().catch((error) => {
  console.error(error.code === 'P2002' ? 'Username sudah digunakan.' : error.message);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
