import './setup';
import test from 'node:test';
import assert from 'node:assert/strict';
import prisma from '../src/lib/prisma';
import { createSetoran } from '../src/services/setoran.service';
import { approveSetoran, cancelSetoran } from '../src/services/setoranTransaction.service';

test('concurrent multi-item approvals and cancellations preserve capacity', async () => {
  const bank = await prisma.bankSampah.findFirstOrThrow({ where: { nama: 'Bank Sampah Mulyorejo' } });
  const warga = await prisma.warga.findFirstOrThrow();
  const slots = await prisma.kapasitasBankSampah.findMany({
    where: { bankSampahId: bank.id }, orderBy: { jenisSampahId: 'asc' },
  });
  const available = slots.filter((slot) => slot.kapasitasMaksKg.minus(slot.terisiKg).gte(2)).slice(0, 2);
  assert.equal(available.length, 2);
  const items = available.map((slot) => ({ jenisSampahId: slot.jenisSampahId, beratKg: 1 }));
  const base = { wargaId: warga.id, bankSampahId: bank.id, metode: 'ANTAR_SENDIRI' };
  try {
    const first = await createSetoran({ ...base, jadwalTanggal: '2027-02-01', items }, 'Pengurus');
    const second = await createSetoran({ ...base, jadwalTanggal: '2027-02-02', items: [...items].reverse() }, 'Pengurus');
    await Promise.all([approveSetoran(first.id, 'Pengurus'), approveSetoran(second.id, 'Pengurus')]);
    const approved = await prisma.kapasitasBankSampah.findMany({ where: { id: { in: available.map((slot) => slot.id) } } });
    for (const before of available) {
      const after = approved.find((slot) => slot.id === before.id)!;
      assert.equal(after.terisiKg.minus(before.terisiKg).toNumber(), 2);
      assert.equal(after.reservasiKg.minus(before.reservasiKg).toNumber(), 2);
    }
    await Promise.all([
      cancelSetoran(first.id, 'Tes pembatalan', 'Pengurus'),
      cancelSetoran(second.id, 'Tes pembatalan', 'Pengurus'),
    ]);
    const cancelled = await prisma.kapasitasBankSampah.findMany({ where: { id: { in: available.map((slot) => slot.id) } } });
    for (const before of available) {
      const after = cancelled.find((slot) => slot.id === before.id)!;
      assert.equal(after.terisiKg.toString(), before.terisiKg.toString());
      assert.equal(after.reservasiKg.toString(), before.reservasiKg.toString());
    }
  } finally {
    await prisma.$disconnect();
  }
});
