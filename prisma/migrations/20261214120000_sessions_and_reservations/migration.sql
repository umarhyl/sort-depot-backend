BEGIN;

CREATE TABLE "Session" (
  "digest" TEXT PRIMARY KEY,
  "userId" INTEGER NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "Session_expiresAt_idx" ON "Session" ("expiresAt");

CREATE UNIQUE INDEX "Setoran_pending_unique"
  ON "Setoran" ("wargaId", "bankSampahId", "jadwalTanggal")
  WHERE "status" = 'DIAJUKAN';

CREATE SEQUENCE "ticket_number" START 21;
SELECT setval('"ticket_number"', GREATEST(20, MAX(split_part("kodeSetoran", '-', 3)::bigint)))
FROM "Setoran" WHERE "kodeSetoran" ~ '^SD-[0-9]{8}-[0-9]+$';

ALTER TABLE "KapasitasBankSampah" ADD COLUMN "reservasiKg" DECIMAL(10,2) NOT NULL DEFAULT 0;
UPDATE "KapasitasBankSampah" k SET "reservasiKg" = r.kg
FROM (
  SELECT s."bankSampahId", d."jenisSampahId", SUM(d."beratKg") AS kg
  FROM "Setoran" s JOIN "DetailSetoran" d ON d."setoranId" = s.id
  WHERE s.status = 'DISETUJUI'
  GROUP BY s."bankSampahId", d."jenisSampahId"
) r WHERE k."bankSampahId" = r."bankSampahId" AND k."jenisSampahId" = r."jenisSampahId";

-- Stop for reconciliation if legacy pickups consumed reserved capacity.
ALTER TABLE "KapasitasBankSampah" ADD CONSTRAINT kapasitas_reservasi_valid
  CHECK ("reservasiKg" BETWEEN 0 AND "terisiKg");
COMMIT;
