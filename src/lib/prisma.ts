import { Prisma, PrismaClient } from '@prisma/client';

export const databaseSchema = new URL(process.env.DATABASE_URL!).searchParams.get('schema') || 'public';
export const sqlSchema = Prisma.raw(`"${databaseSchema.replace(/"/g, '""')}"`);

// Reuse one client across tsx watch reloads to avoid exhausting Neon connection limits.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    // Accommodate cross-region RTT on Neon serverless interactive transactions.
    transactionOptions: {
      maxWait: 10_000,
      timeout: 20_000,
    },
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export default prisma;
