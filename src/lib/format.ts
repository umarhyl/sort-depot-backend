import { Prisma } from '@prisma/client';

export type NumericLike = Prisma.Decimal | number | string | null | undefined;

export function toNumber(value: NumericLike): number {
  if (value === null || value === undefined) return 0;
  return Number(value);
}

// Rumus pembulatan poin tunggal agar konsisten antara FE dan BE
export function calcSubtotalPoin(beratKg: NumericLike, poinPerKg: number): number {
  return Math.round(toNumber(beratKg) * poinPerKg);
}

export function formatDateOnly(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString().slice(0, 10);
}
