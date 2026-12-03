-- CreateEnum
CREATE TYPE "KategoriSampah" AS ENUM ('PLASTIK', 'KERTAS', 'LOGAM', 'KACA', 'MINYAK_JELANTAH', 'ELEKTRONIK');

-- CreateEnum
CREATE TYPE "MetodeSetoran" AS ENUM ('ANTAR_SENDIRI', 'JEMPUT');

-- CreateEnum
CREATE TYPE "StatusSetoran" AS ENUM ('DIAJUKAN', 'DISETUJUI', 'SELESAI', 'DITOLAK', 'DIBATALKAN');

-- CreateTable
CREATE TABLE "Warga" (
    "id" SERIAL NOT NULL,
    "nama" TEXT NOT NULL,
    "noTelepon" TEXT NOT NULL,
    "alamat" TEXT NOT NULL,
    "saldoPoin" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Warga_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankSampah" (
    "id" SERIAL NOT NULL,
    "nama" TEXT NOT NULL,
    "kecamatan" TEXT NOT NULL,
    "alamat" TEXT NOT NULL,
    "aktif" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankSampah_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JenisSampah" (
    "id" SERIAL NOT NULL,
    "nama" TEXT NOT NULL,
    "kategori" "KategoriSampah" NOT NULL,
    "poinPerKg" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JenisSampah_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KapasitasBankSampah" (
    "id" SERIAL NOT NULL,
    "bankSampahId" INTEGER NOT NULL,
    "jenisSampahId" INTEGER NOT NULL,
    "kapasitasMaksKg" DECIMAL(10,2) NOT NULL,
    "terisiKg" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KapasitasBankSampah_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Setoran" (
    "id" SERIAL NOT NULL,
    "kodeSetoran" TEXT NOT NULL,
    "wargaId" INTEGER NOT NULL,
    "bankSampahId" INTEGER NOT NULL,
    "metode" "MetodeSetoran" NOT NULL,
    "jadwalTanggal" DATE NOT NULL,
    "status" "StatusSetoran" NOT NULL DEFAULT 'DIAJUKAN',
    "totalBeratKg" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "totalPoin" INTEGER NOT NULL DEFAULT 0,
    "catatan" TEXT,
    "alasanStatus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Setoran_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DetailSetoran" (
    "id" SERIAL NOT NULL,
    "setoranId" INTEGER NOT NULL,
    "jenisSampahId" INTEGER NOT NULL,
    "beratKg" DECIMAL(10,2) NOT NULL,
    "poinPerKgSnapshot" INTEGER NOT NULL,
    "subtotalPoin" INTEGER NOT NULL,

    CONSTRAINT "DetailSetoran_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LogSetoran" (
    "id" SERIAL NOT NULL,
    "setoranId" INTEGER NOT NULL,
    "statusSebelumnya" "StatusSetoran",
    "statusBaru" "StatusSetoran" NOT NULL,
    "aksi" TEXT NOT NULL,
    "aktor" TEXT NOT NULL,
    "keterangan" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LogSetoran_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Warga_noTelepon_key" ON "Warga"("noTelepon");

-- CreateIndex
CREATE UNIQUE INDEX "BankSampah_nama_key" ON "BankSampah"("nama");

-- CreateIndex
CREATE UNIQUE INDEX "JenisSampah_nama_key" ON "JenisSampah"("nama");

-- CreateIndex
CREATE UNIQUE INDEX "KapasitasBankSampah_bankSampahId_jenisSampahId_key" ON "KapasitasBankSampah"("bankSampahId", "jenisSampahId");

-- CreateIndex
CREATE UNIQUE INDEX "Setoran_kodeSetoran_key" ON "Setoran"("kodeSetoran");

-- CreateIndex
CREATE INDEX "Setoran_status_idx" ON "Setoran"("status");

-- CreateIndex
CREATE INDEX "Setoran_bankSampahId_idx" ON "Setoran"("bankSampahId");

-- CreateIndex
CREATE INDEX "Setoran_wargaId_idx" ON "Setoran"("wargaId");

-- CreateIndex
CREATE INDEX "Setoran_wargaId_bankSampahId_jadwalTanggal_status_idx" ON "Setoran"("wargaId", "bankSampahId", "jadwalTanggal", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DetailSetoran_setoranId_jenisSampahId_key" ON "DetailSetoran"("setoranId", "jenisSampahId");

-- CreateIndex
CREATE INDEX "LogSetoran_setoranId_idx" ON "LogSetoran"("setoranId");

-- AddForeignKey
ALTER TABLE "KapasitasBankSampah" ADD CONSTRAINT "KapasitasBankSampah_bankSampahId_fkey" FOREIGN KEY ("bankSampahId") REFERENCES "BankSampah"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KapasitasBankSampah" ADD CONSTRAINT "KapasitasBankSampah_jenisSampahId_fkey" FOREIGN KEY ("jenisSampahId") REFERENCES "JenisSampah"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Setoran" ADD CONSTRAINT "Setoran_wargaId_fkey" FOREIGN KEY ("wargaId") REFERENCES "Warga"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Setoran" ADD CONSTRAINT "Setoran_bankSampahId_fkey" FOREIGN KEY ("bankSampahId") REFERENCES "BankSampah"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DetailSetoran" ADD CONSTRAINT "DetailSetoran_setoranId_fkey" FOREIGN KEY ("setoranId") REFERENCES "Setoran"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DetailSetoran" ADD CONSTRAINT "DetailSetoran_jenisSampahId_fkey" FOREIGN KEY ("jenisSampahId") REFERENCES "JenisSampah"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LogSetoran" ADD CONSTRAINT "LogSetoran_setoranId_fkey" FOREIGN KEY ("setoranId") REFERENCES "Setoran"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Constraint kapasitas gudang sesuai PRD §4.3 & schema.prisma
ALTER TABLE "KapasitasBankSampah" ADD CONSTRAINT kapasitas_terisi_valid CHECK ("terisiKg" >= 0 AND "terisiKg" <= "kapasitasMaksKg");
