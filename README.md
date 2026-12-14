# Sort Depot — Backend

REST API untuk **Sort Depot** (Sistem Pengelolaan Setoran Sampah Daur Ulang & Kapasitas Bank Sampah) — Proyek Akhir Pemrograman Web (`ET234305`), Departemen Teknologi Informasi ITS.

- **Stack:** Express 4, TypeScript, Prisma 6, PostgreSQL lokal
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

## ERD (9 Tabel)

```mermaid
erDiagram
    WARGA o|--o| USER : memiliki
    USER ||--o{ SESSION : memiliki
    WARGA ||--o{ SETORAN : mengajukan
    BANK_SAMPAH ||--o{ SETORAN : menerima
    BANK_SAMPAH ||--o{ KAPASITAS_BANK_SAMPAH : memiliki
    JENIS_SAMPAH ||--o{ KAPASITAS_BANK_SAMPAH : ditampung_di
    SETORAN ||--|{ DETAIL_SETORAN : memuat
    JENIS_SAMPAH ||--o{ DETAIL_SETORAN : termasuk_dalam
    SETORAN ||--o{ LOG_SETORAN : mencatat

    USER {
        int id PK
        string username UK
        string passwordHash
        string nama
        enum role
        int wargaId FK
        datetime createdAt
    }
    SESSION {
        string digest PK
        int userId FK
        datetime expiresAt
    }
    WARGA {
        int id PK
        string nama
        string noTelepon UK
        string alamat
        int saldoPoin
        datetime createdAt
    }
    BANK_SAMPAH {
        int id PK
        string nama UK
        string kecamatan
        string alamat
        boolean aktif
        datetime createdAt
    }
    JENIS_SAMPAH {
        int id PK
        string nama UK
        enum kategori
        int poinPerKg
        datetime createdAt
    }
    KAPASITAS_BANK_SAMPAH {
        int id PK
        int bankSampahId FK
        int jenisSampahId FK
        decimal kapasitasMaksKg
        decimal reservasiKg
        decimal terisiKg
        datetime updatedAt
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
        string catatan
        string alasanStatus
        datetime createdAt
        datetime updatedAt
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
        string keterangan
        datetime createdAt
    }
```

---

## Struktur Folder

```text
prisma/
├── schema.prisma        # 9 tabel relasional + enum + index
└── seed.ts              # 6 jenis, 4 bank (1 nonaktif), 5 warga, 18 kapasitas, 20 setoran
src/
├── app.ts               # Entry point Express
├── lib/
│   ├── prisma.ts        # Singleton PrismaClient
│   └── format.ts        # Konversi Decimal -> Number & pembulatan poin
├── middleware/          # Autentikasi, otorisasi & error handler
├── routes/              # Definisi endpoint Express
├── controllers/         # Validasi request & response HTTP
└── services/            # Logika bisnis & prisma.$transaction
test/
├── smoke.test.ts        # Uji integrasi API
├── transaction-concurrency.test.ts # Uji transaksi bersamaan
└── validation.test.ts   # Uji validasi tanpa database
```

---

## Cara Menjalankan

Gunakan Node.js 22.18+ atau 24+ dan PostgreSQL lokal. Contoh berikut memakai Ubuntu di WSL dan menjalankan backend dari PowerShell Windows.

1. Instal dan nyalakan PostgreSQL di Ubuntu WSL:

   ```bash
   sudo apt update
   sudo apt install postgresql postgresql-contrib
   sudo service postgresql start
   pg_lsclusters
   ```

   Catat port cluster yang aktif. Port umumnya `5432`, tetapi bisa berbeda, misalnya `5433`.

2. Buat pengguna dan database demo. Sesuaikan `5432` dengan port cluster, lalu ganti `PASSWORD_KAMU` dengan kata sandi sendiri:

   ```bash
   sudo -u postgres psql -p 5432 -d postgres
   ```

   ```sql
   CREATE USER sort_depot_local WITH PASSWORD 'PASSWORD_KAMU';
   CREATE DATABASE sort_depot_demo OWNER sort_depot_local;
   \q
   ```

   Jika pengguna atau database sudah ada, gunakan konfigurasi yang sesuai; jangan membuat ulang atau me-reset database yang berisi data yang ingin disimpan.

3. Di PowerShell pada folder backend, instal dependensi dan salin konfigurasi:

   ```powershell
   npm ci
   Copy-Item .env.example .env
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

   Isi `DATABASE_URL` dan `DIRECT_URL` di `.env` dengan koneksi lokal yang sama, serta isi `AUTH_SECRET` dengan hasil kunci acak di atas:

   ```env
   PORT=3000
   CORS_ORIGIN=http://localhost:5173
   DATABASE_URL="postgresql://sort_depot_local:PASSWORD_KAMU@127.0.0.1:5432/sort_depot_demo?schema=public"
   DIRECT_URL="postgresql://sort_depot_local:PASSWORD_KAMU@127.0.0.1:5432/sort_depot_demo?schema=public"
   AUTH_SECRET="ISI_DENGAN_KUNCI_ACAK"
   TEST_DATABASE_URL=""
   ```

   Sesuaikan port, pengguna, kata sandi, dan nama database. Karakter khusus dalam kata sandi URL harus di-URL-encode. Jangan bagikan atau commit `.env`.

4. Terapkan migrasi, isi data demo, dan jalankan backend:

   ```powershell
   npm run db:setup
   npm run seed:demo
   npm run dev
   ```

   Seed contoh ini menggunakan database berakhiran `_demo`. Jika menggunakan nama `sort_depot`, jalankan `$env:SEED_DATABASE_CONFIRM='sort_depot'` pada sesi PowerShell sebelum seed. Seed ditujukan untuk data demo, bukan data produksi.

5. Periksa backend di `http://localhost:3000/api/health` dan koneksi PostgreSQL di `http://localhost:3000/api/health/db`. Mulai ulang backend setelah mengubah `.env`.

---

## Akun, pengujian dan deployment

- Akun warga dapat mendaftar melalui `POST /api/auth/register`; login di `POST /api/auth/login`, sesi diperiksa di `GET /api/auth/me`, dan logout di `POST /api/auth/logout`. Frontend menggunakan cookie HttpOnly; API juga menerima Bearer token. Warga hanya dapat mengakses setoran miliknya, sementara perubahan master dan transisi status memerlukan peran pengurus.
- Gunakan Node.js 22.18+ atau 24+. Untuk produksi gunakan NODE_ENV=production dan HTTPS. Teruskan /api dari host frontend ke Express. Batas login dan registrasi gabungan 20 permintaan per menit per IP per proses. Atur pembatasan juga di proxy jika memakai beberapa proses.
- Untuk membuat pengurus baru, pasang STAFF_USERNAME dan STAFF_PASSWORD unik (minimal 16 karakter) di lingkungan proses lalu jalankan `npm run staff:create`. Hapus variabel setelah selesai. Akun yang sudah ada tidak ditimpa.
- Data contoh ditujukan untuk basis data berakhiran _demo atau _test. Jalankan `npm run seed:demo` setelah migrasi. Untuk nama lain di luar produksi, set `SEED_DATABASE_CONFIRM` ke nama database yang tepat hanya saat menjalankan seed. Kata sandi demo lama ditolak di produksi.
- Akun dari seed demo: pengurus `pengurus@sortdepot.id` / `pengurus123`, warga `budi@sortdepot.id` atau `siti@sortdepot.id` / `warga123`. Akun dan kata sandi ini hanya untuk lingkungan demo/tes.
- Jalankan `npm test` dengan TEST_DATABASE_URL yang menunjuk koneksi langsung ke PostgreSQL khusus berakhiran _test. Setiap eksekusi membuat skema acak, menerapkan migrasi, mengisi data contoh dan menghapus skema tersebut setelah tes.
- Jalankan `npm run test:unit` untuk memeriksa validasi tanpa database.
- Jalankan `npm run test:concurrency` dengan `TEST_DATABASE_URL` yang sama untuk menguji persetujuan dan pembatalan multi-item bersamaan.
- `terisiKg` mencakup reservasi (`reservasiKg`) dan stok fisik. Persetujuan menaikkan keduanya; penyelesaian melepas reservasi tanpa mengurangi `terisiKg`; pembatalan mengurangi keduanya. Pengangkutan dibatasi `terisiKg - reservasiKg`.

## Kontribusi Anggota

| Nama | NRP | Peran | Kontribusi Utama |
| :--- | :--- | :---: | :--- |
| Umar | 5027251005 | **BE 1** | Skema Prisma (9 tabel), migrasi + `CHECK` constraint, seed 20 setoran, transaksi atomik (`approve`, `reject`, `complete`, `cancel`, `angkut`), konfigurasi PostgreSQL, automated test |
| Yovi Prayudya Rizky Ramadhani | 5027251107 | **BE 2** | CRUD master data (`bank-sampah`, `jenis-sampah`, `warga`, `kapasitas`), `GET /api/setoran` (search/filter/sort/pagination), dropdown options, `GET /api/dashboard/summary` |
| Muhammad Satrio Utomo | 5027251022 | **FE 1** | Halaman Daftar Setoran (`/setoran`), Formulir Setoran multi-item (`/setoran/baru`, `/setoran/:id/edit`), Detail Setoran (`/setoran/:id`) |
| Akhdan Hafiz Anugrah | 5027251094 | **FE 2** | Design system & layout, Dashboard Monitoring (filter & auto-refresh 30 dtk), Master Data & Kapasitas (+ fitur Angkut), QA & dokumentasi |

---

## Bukti 3 Skenario Uji

Skenario berikut pernah diverifikasi melalui `npm test` ([test/smoke.test.ts](./test/smoke.test.ts)) pada skema PostgreSQL terisolasi; jalankan kembali untuk memverifikasi kondisi lingkungan saat ini:

| Skenario Uji | Cakupan Pengujian (`npm test`) | Status |
| :--- | :--- | :---: |
| **1. Alur Berhasil (Positive Case)** | `POST /api/setoran` (5 kg Botol PET + 3 kg Kardus di Sukolilo) → `POST /approve` (`terisiKg` naik tepat 5 & 3 kg) → `POST /complete` (`saldoPoin` naik 2.100 poin, 3 entri `LogSetoran`). | **PASS** |
| **2a. Negative Case — Kapasitas Kurang (Rollback)** | `POST /approve` pada `SD-20261130-016` (4 kg PET + 10 kg Minyak Jelantah saat sisa jelantah 4 kg) → `400 CAPACITY_EXCEEDED`, status tetap `DIAJUKAN`, `terisiKg` PET tidak berubah, tidak ada log baru. | **PASS** |
| **2b. Negative Case — Aksi Ganda, Race Condition, Cancel & Angkut** | Klik ganda paralel `approve`/`complete` → 1× `200`, 1× `409`; `complete` dari `DIAJUKAN` → `409`; 2 setoran paralel rebutan sisa jelantah → 1× `200`, 1× `400`; `cancel` mengembalikan `terisiKg`; `angkut` valid & invalid (`400 INVALID_AMOUNT`). | **PASS** |
| **3. Dashboard Sesuai Data Lintas Halaman** | Filter `bankSampahId = Sukolilo` menarik semua halaman `GET /api/setoran?limit=5` lalu mencocokkan `totalSetoran`, `totalBeratKg`, `totalPoin`, dan `perStatus` dengan `GET /api/dashboard/summary`. | **PASS** |

*(Tangkapan layar antarmuka terbaru & bukti visual pengujian tersedia pada repositori frontend di `sort-depot-frontend/README.md`.)*
