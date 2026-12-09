# Sort Depot — Backend

REST API untuk **Sort Depot** (Sistem Pengelolaan Setoran Sampah Daur Ulang & Kapasitas Bank Sampah) — Proyek Akhir Pemrograman Web (`ET234305`), Departemen Teknologi Informasi ITS.

- **Stack:** Express 4, TypeScript, Prisma 6, PostgreSQL (lokal/Neon)
- **Repositori Frontend:** https://github.com/umarhyl/sort-depot-frontend
- **Kontrak API JSON:** lihat [API_CONTRACT.md](./API_CONTRACT.md)

---

## Analisis Singkat

- **Masalah:** Warga kesulitan mengetahui bank sampah yang masih menerima jenis sampah tertentu beserta ketersediaan kapasitasnya, sementara pengurus mencatat berat sampah, kapasitas gudang, dan poin warga secara manual sehingga rawan gudang *overload*, salah hitung poin, dan verifikasi ganda.
- **Pengguna:** **Warga** (mengajukan setoran multi-jenis sampah & memantau poin) dan **Pengurus Bank Sampah** (mengelola master/kapasitas, verifikasi setoran, dan monitoring dashboard).
- **Proses Bisnis (5 Status, 2 Percabangan):**
  `DIAJUKAN` → `DITOLAK` *atau* `DISETUJUI` (cek & reservasi kapasitas gudang secara atomik) → `SELESAI` (tambah saldo poin warga) *atau* `DIBATALKAN` (kembalikan kapasitas gudang).
- **Aturan Bisnis & Transaksi:** Pembatasan transisi status (`409`), cek kapasitas tersisa pada semua item (rollback total jika 1 item melebihi kapasitas), pencegahan duplikasi & aksi ganda, pengangkutan gudang (`POST /api/kapasitas/:id/angkut`), dan pencatatan `LogSetoran` di dalam `prisma.$transaction`.

---

## ERD (7 Tabel: Induk–Detail + Many-to-Many + Log)

```mermaid
erDiagram
    WARGA ||--o{ SETORAN : mengajukan
    BANK_SAMPAH ||--o{ SETORAN : menerima
    BANK_SAMPAH ||--o{ KAPASITAS_BANK_SAMPAH : memiliki
    JENIS_SAMPAH ||--o{ KAPASITAS_BANK_SAMPAH : ditampung_di
    SETORAN ||--|{ DETAIL_SETORAN : memuat
    JENIS_SAMPAH ||--o{ DETAIL_SETORAN : termasuk_dalam
    SETORAN ||--o{ LOG_SETORAN : mencatat

    WARGA {
        int id PK
        string nama
        string noTelepon UK
        string alamat
        int saldoPoin
    }
    BANK_SAMPAH {
        int id PK
        string nama UK
        string kecamatan
        string alamat
        boolean aktif
    }
    JENIS_SAMPAH {
        int id PK
        string nama UK
        enum kategori
        int poinPerKg
    }
    KAPASITAS_BANK_SAMPAH {
        int id PK
        int bankSampahId FK
        int jenisSampahId FK
        decimal kapasitasMaksKg
        decimal terisiKg
    }
    SETORAN {
        int id PK
        string kodeSetoran UK
        int wargaId FK
        int bankSampahId FK
        enum metode
        date jadwalTanggal
        enum status
        decimal totalBeratKg
        int totalPoin
    }
    DETAIL_SETORAN {
        int id PK
        int setoranId FK
        int jenisSampahId FK
        decimal beratKg
        int poinPerKgSnapshot
        int subtotalPoin
    }
    LOG_SETORAN {
        int id PK
        int setoranId FK
        enum statusSebelumnya
        enum statusBaru
        string aksi
        string aktor
    }
```

---

## Struktur Folder

```text
prisma/
├── schema.prisma        # 7 tabel relasional + enum + index
└── seed.ts              # 6 jenis, 4 bank (1 nonaktif), 5 warga, 18 kapasitas, 20 setoran
src/
├── app.ts               # Entry point Express
├── lib/
│   ├── prisma.ts        # Singleton PrismaClient
│   └── format.ts        # Konversi Decimal -> Number & pembulatan poin
├── middleware/          # Error handler & AppError
├── routes/              # Definisi endpoint Express
├── controllers/         # Validasi request & response HTTP
└── services/            # Logika bisnis & prisma.$transaction
test/
└── smoke.test.ts        # Automated test (tsx --test)
```

---

## Cara Menjalankan

```powershell
npm install
copy .env.example .env
# Edit DATABASE_URL (pooled) & DIRECT_URL (direct) di .env untuk Neon atau PostgreSQL lokal
npm run prisma:generate
npm run prisma:deploy
npm run seed
npm run typecheck
npm test
npm run dev
```

### Setup Database Neon (PostgreSQL Serverless)

1. Buat project baru di [Neon Console](https://console.neon.tech) (pilih region terdekat, mis. `aws-ap-southeast-1`).
2. Di halaman **Connection Details**, salin dua URL ke `.env`:
   - **Pooled connection** -> `DATABASE_URL` (tambahkan `&pgbouncer=true&connect_timeout=15` di belakang `?sslmode=require`).
   - **Direct connection** (uncheck *Pooled*) -> `DIRECT_URL` (dipakai otomatis oleh Prisma saat migrasi).
3. Jalankan migrasi dan seed sekaligus:

```powershell
npm run db:setup
```

4. Cek server aktif di `http://localhost:3000/api/health` dan koneksi database di `http://localhost:3000/api/health/db`.

---

## Kontribusi Anggota

| Nama | NRP | Peran |
| :--- | :--- | :--- |
| Umar | 5027251005 | BE 1 |
| Yovi Prayudya Rizky Ramadhani | 5027251107 | BE 2 |
| Muhammad Satrio Utomo | 5027251022 | FE 1 |
| Akhdan Hafiz Anugrah | 5027251094 | FE 2 |

---

## Bukti 3 Skenario Uji

1. **Alur Berhasil (Positive Case):** Uji setoran `SD-20261130-017` (`5 kg` Botol PET + `3 kg` Kardus di Bank Sampah Sukolilo) dari `DIAJUKAN` → `DISETUJUI` → `SELESAI`. *(Tempel tangkapan layar hasil uji di sini.)*
2. **Negative Case (Rollback & Aksi Ganda):**
   - Uji `approve` pada `SD-20261130-016` (`4 kg` Botol PET + `10 kg` Minyak Jelantah saat sisa kapasitas jelantah `4 kg`) → gagal `400` dan `terisiKg` Botol PET tidak berubah.
   - Uji kirim ulang `approve`/`complete` → ditolak `409`; uji `cancel` dari `DISETUJUI` → `terisiKg` kembali berkurang. *(Tempel tangkapan layar hasil uji di sini.)*
3. **Dashboard Sesuai Data Lintas Halaman:** Filter `Bank Sampah Sukolilo` pada 20 setoran (`limit=5`, 4 halaman) dan cocokkan rekap Dashboard dengan total seluruh halaman serta pembaruan auto-refresh. *(Tempel tangkapan layar di sini.)*
