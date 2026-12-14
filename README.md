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

| Nama | NRP | Peran | Kontribusi Utama |
| :--- | :--- | :---: | :--- |
| Umar | 5027251005 | **BE 1** | Skema Prisma (7 tabel), migrasi + `CHECK` constraint, seed 20 setoran, transaksi atomik (`approve`, `reject`, `complete`, `cancel`, `angkut`), konfigurasi Neon, automated test |
| Yovi Prayudya Rizky Ramadhani | 5027251107 | **BE 2** | CRUD master data (`bank-sampah`, `jenis-sampah`, `warga`, `kapasitas`), `GET /api/setoran` (search/filter/sort/pagination), dropdown options, `GET /api/dashboard/summary` |
| Muhammad Satrio Utomo | 5027251022 | **FE 1** | Halaman Daftar Setoran (`/setoran`), Formulir Setoran multi-item (`/setoran/baru`, `/setoran/:id/edit`), Detail Setoran (`/setoran/:id`) |
| Akhdan Hafiz Anugrah | 5027251094 | **FE 2** | Design system & layout, Dashboard Monitoring (filter & auto-refresh 15 dtk), Master Data & Kapasitas (+ fitur Angkut), QA & dokumentasi |

---

## Bukti 3 Skenario Uji

Seluruh skenario uji wajib sudah diverifikasi secara otomatis melalui `npm test` ([test/smoke.test.ts](./test/smoke.test.ts)) langsung terhadap database Neon PostgreSQL:

| Skenario Uji | Cakupan Pengujian (`npm test`) | Status |
| :--- | :--- | :---: |
| **1. Alur Berhasil (Positive Case)** | `POST /api/setoran` (5 kg Botol PET + 3 kg Kardus di Sukolilo) → `POST /approve` (`terisiKg` naik tepat 5 & 3 kg) → `POST /complete` (`saldoPoin` naik 2.100 poin, 3 entri `LogSetoran`). | **PASS** |
| **2a. Negative Case — Kapasitas Kurang (Rollback)** | `POST /approve` pada `SD-20261130-016` (4 kg PET + 10 kg Minyak Jelantah saat sisa jelantah 4 kg) → `400 CAPACITY_EXCEEDED`, status tetap `DIAJUKAN`, `terisiKg` PET tidak berubah, tidak ada log baru. | **PASS** |
| **2b. Negative Case — Aksi Ganda, Race Condition, Cancel & Angkut** | Klik ganda paralel `approve`/`complete` → 1× `200`, 1× `409`; `complete` dari `DIAJUKAN` → `409`; 2 setoran paralel rebutan sisa jelantah → 1× `200`, 1× `400`; `cancel` mengembalikan `terisiKg`; `angkut` valid & invalid (`400 INVALID_AMOUNT`). | **PASS** |
| **3. Dashboard Sesuai Data Lintas Halaman** | Filter `bankSampahId = Sukolilo` menarik semua halaman `GET /api/setoran?limit=5` lalu mencocokkan `totalSetoran`, `totalBeratKg`, `totalPoin`, dan `perStatus` dengan `GET /api/dashboard/summary`. | **PASS** |

*(Tangkapan layar antarmuka terbaru & bukti visual pengujian tersedia pada repositori frontend di `sort-depot-frontend/README.md`.)*
