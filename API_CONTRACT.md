# API Contract — Sort Depot

Kontrak JSON bersama untuk tim **Backend (`sort-depot-backend`)** dan **Frontend (`sort-depot-frontend`)**.

## Konvensi Global
- **Base URL lokal:** `http://localhost:3000/api`
- **Format sukses:** `{ "data": <object|array>, "meta": <optional object> }`
- **Format error:** `{ "error": { "code": "<STRING_CODE>", "message": "<pesan manusiawi>", "details": [] } }`
- **Tipe angka:** Kolom berat dan kapasitas (`beratKg`, `totalBeratKg`, `kapasitasMaksKg`, `reservasiKg`, `terisiKg`, `sisaKg`) dikirim sebagai JSON number.
- **Format tanggal:** `jadwalTanggal` menggunakan string ISO tanggal `YYYY-MM-DD`.
- **Rumus poin (FE & BE identik):** `subtotalPoin = Math.round(Number(beratKg) * poinPerKg)`.
- **Sesi:** Endpoint bisnis memerlukan sesi melalui cookie HttpOnly atau Bearer token. Peran dan aktor log mengikuti akun. Endpoint health, login, register, dan logout tidak mensyaratkan sesi.
- **Hak akses:** Warga hanya melihat dan mengubah setoran miliknya; `wargaId` saat warga membuat atau mengubah setoran diambil dari akun. Pengurus dapat mengelola setoran semua warga. Transisi status, semua endpoint `/warga`, dan perubahan master atau kapasitas khusus pengurus. Pembacaan bank sampah, jenis sampah, kapasitas, opsi, dan dashboard tersedia bagi pengguna yang masuk.
- **Validasi:** ID merupakan bilangan bulat `1–2147483647`. Berat dan kapasitas berupa angka `0.01–99999999.99` dengan maksimal dua desimal. Kapasitas terisi mencakup stok fisik dan reservasi untuk setoran `DISETUJUI`.
- **Error umum:** sesi tidak valid `401 UNAUTHORIZED`, tidak berhak `403 FORBIDDEN`, JSON tidak valid `400 INVALID_JSON`, body terlalu besar `413 PAYLOAD_TOO_LARGE`, data tidak ditemukan `404 NOT_FOUND`, dan endpoint tidak ditemukan `404 ROUTE_NOT_FOUND`.

---

## 0. Autentikasi (`/api/auth`)

**`POST /api/auth/login`** menerima `{ "username": "budi@sortdepot.id", "password": "..." }` dan mengembalikan `200` dengan cookie sesi serta:

```json
{
  "data": {
    "user": {
      "id": 2,
      "username": "budi@sortdepot.id",
      "nama": "Budi Santoso",
      "role": "WARGA",
      "wargaId": 1,
      "warga": { "id": 1, "nama": "Budi Santoso", "noTelepon": "081234567001", "alamat": "Keputih Gang 3 No. 10", "saldoPoin": 0 }
    },
    "token": "<token-sesi>"
  }
}
```

- **`POST /api/auth/register`** menerima `{ "nama", "noTelepon", "alamat", "username", "password" }`; membuat profil dan akun `WARGA`, membuka sesi, dan mengembalikan `201` dengan bentuk respons seperti login. Semua field wajib; username minimal 3 karakter, password minimal 6 karakter dan tidak boleh menggunakan kata sandi demo. Username disimpan dalam huruf kecil. Username atau nomor telepon duplikat → `409 DUPLICATE_RECORD`.
- **`GET /api/auth/me`** memerlukan sesi dan mengembalikan `{ "data": { "user": { ... } } }` tanpa `token`. Akun pengurus dapat memiliki `wargaId` dan `warga` bernilai `null`.
- **`POST /api/auth/logout`** mencabut sesi jika token tersedia, menghapus cookie, dan mengembalikan `{ "data": { "loggedOut": true } }`.
- Kredensial login salah → `401 INVALID_CREDENTIALS`. Login dan register dibatasi bersama 20 permintaan per menit per IP per proses; melebihi batas → `429 RATE_LIMIT`.
- Cookie memakai `HttpOnly` dan `SameSite=Lax`; pada produksi juga `Secure`. Untuk API lintas klien, token dapat dikirim sebagai `Authorization: Bearer <token-sesi>`.

**Health:** `GET /api/health` mengembalikan `{ "data": { "service": "sort-depot-backend", "status": "ok" } }`; `GET /api/health/db` mengembalikan `{ "data": { "service": "sort-depot-backend", "database": "connected" } }` atau `503 DATABASE_UNAVAILABLE`.

---

## 1. Dropdown Options (`GET /api/options/setoran-form?bankSampahId=1`)
```json
{
  "data": {
    "warga": [
      { "id": 1, "nama": "Budi Santoso", "noTelepon": "081234567890", "saldoPoin": 2400 }
    ],
    "bankSampah": [
      { "id": 1, "nama": "Bank Sampah Sukolilo", "kecamatan": "Sukolilo" }
    ],
    "jenisSampah": [
      {
        "id": 1,
        "nama": "Botol Plastik PET",
        "kategori": "PLASTIK",
        "poinPerKg": 300,
        "kapasitasMaksKg": 100,
        "terisiKg": 32.5,
        "sisaKg": 67.5
      }
    ]
  }
}
```
Jika `bankSampahId` tidak dikirim, `jenisSampah` adalah `[]`. Daftar `warga` hanya berisi profil akun sendiri untuk peran `WARGA`; pengurus menerima seluruh warga. Daftar bank hanya memuat bank aktif.

---

## 2. Daftar Setoran (`GET /api/setoran`)
**Query params:**
- `q` (string, cari di `kodeSetoran`, `warga.nama`, `bankSampah.nama`)
- `status` (`DIAJUKAN | DISETUJUI | SELESAI | DITOLAK | DIBATALKAN`)
- `bankSampahId` (int)
- `metode` (`ANTAR_SENDIRI | JEMPUT`)
- `kategori` (`PLASTIK | KERTAS | LOGAM | KACA | MINYAK_JELANTAH | ELEKTRONIK`)
- `dateFrom`, `dateTo` (`YYYY-MM-DD`, filter `jadwalTanggal`)
- `sortBy` (`createdAt | jadwalTanggal | totalBeratKg | totalPoin`, default `createdAt`)
- `sortOrder` (`asc | desc`, default `desc`)
- `page` (int, default `1`), `limit` (int, default `5`, maks `50`); offset `(page - 1) * limit` maksimal `2147483647`.

Warga hanya menerima setoran miliknya; pengurus menerima seluruh data yang cocok dengan filter.

**Response `200 OK`:**
```json
{
  "data": [
    {
      "id": 1,
      "kodeSetoran": "SD-20261125-001",
      "status": "SELESAI",
      "metode": "ANTAR_SENDIRI",
      "jadwalTanggal": "2026-11-25",
      "totalBeratKg": 8,
      "totalPoin": 2100,
      "warga": { "id": 1, "nama": "Budi Santoso" },
      "bankSampah": { "id": 1, "nama": "Bank Sampah Sukolilo" },
      "jumlahItem": 2,
      "createdAt": "2026-11-25T02:00:00.000Z"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 5,
    "totalItems": 20,
    "totalPages": 4
  }
}
```

---

## 3. Detail Setoran (`GET /api/setoran/:id`)
**Response `200 OK`:**
```json
{
  "data": {
    "id": 1,
    "kodeSetoran": "SD-20261125-001",
    "status": "DIAJUKAN",
    "metode": "JEMPUT",
    "jadwalTanggal": "2026-12-02",
    "totalBeratKg": 8,
    "totalPoin": 2100,
    "catatan": "Sudah dipilah dan dicuci",
    "alasanStatus": null,
    "warga": { "id": 1, "nama": "Budi Santoso", "noTelepon": "081234567890", "saldoPoin": 2400 },
    "bankSampah": { "id": 1, "nama": "Bank Sampah Sukolilo", "kecamatan": "Sukolilo", "aktif": true },
    "detailSetoran": [
      {
        "id": 11,
        "jenisSampahId": 1,
        "namaJenis": "Botol Plastik PET",
        "kategori": "PLASTIK",
        "beratKg": 5,
        "poinPerKgSnapshot": 300,
        "subtotalPoin": 1500,
        "sisaKapasitasKg": 67.5
      },
      {
        "id": 12,
        "jenisSampahId": 2,
        "namaJenis": "Kardus Bekas",
        "kategori": "KERTAS",
        "beratKg": 3,
        "poinPerKgSnapshot": 200,
        "subtotalPoin": 600,
        "sisaKapasitasKg": 50
      }
    ],
    "logSetoran": [
      {
        "id": 21,
        "setoranId": 1,
        "statusSebelumnya": null,
        "statusBaru": "DIAJUKAN",
        "aksi": "CREATE",
        "aktor": "Warga",
        "keterangan": "Pengajuan setoran dibuat",
        "createdAt": "2026-11-30T03:00:00.000Z"
      }
    ]
  }
}
```

Warga yang mengakses detail setoran warga lain menerima `403 FORBIDDEN`.

---

## 4. Buat & Edit Setoran (`POST /api/setoran` & `PUT /api/setoran/:id`)
**Request Body:**
```json
{
  "wargaId": 1,
  "bankSampahId": 1,
  "metode": "ANTAR_SENDIRI",
  "jadwalTanggal": "2026-12-03",
  "catatan": "Kardus sudah diikat",
  "items": [
    { "jenisSampahId": 1, "beratKg": 5 },
    { "jenisSampahId": 2, "beratKg": 3 }
  ]
}
```
- `POST` mengembalikan `201 Created` dengan object detail setoran.
- Untuk `WARGA`, `wargaId` dalam body diabaikan dan diganti dengan ID profil dari sesi; pengurus menentukan `wargaId`. `PUT` mengembalikan detail setoran yang telah diubah.
- `PUT` hanya diizinkan saat status `DIAJUKAN` (selain itu `409 INVALID_STATUS_TRANSITION`).
- Validasi gagal (items kosong, `beratKg <= 0`, duplikat `jenisSampahId`, bank sampah nonaktif, jenis sampah tidak diterima bank sampah) → `400 VALIDATION_ERROR`.
- Warga sudah punya setoran `DIAJUKAN` di `bankSampahId` + `jadwalTanggal` sama → `409 DUPLICATE_SUBMISSION`.
- `DELETE /api/setoran/:id` hanya untuk setoran `DIAJUKAN` dan mengembalikan `{ "data": { "id": 1, "deleted": true } }`; warga hanya boleh menghapus miliknya.

---

## 5. Aksi Transisi Status (`POST /api/setoran/:id/<aksi>`)
Semua aksi pada bagian ini memerlukan peran `PENGURUS` dan mengembalikan detail setoran setelah transisi berhasil.
- **`POST /api/setoran/:id/approve`** — tanpa body
  - Gagal kapasitas kurang → `400 CAPACITY_EXCEEDED`, contoh:
    ```json
    {
      "error": {
        "code": "CAPACITY_EXCEEDED",
        "message": "Kapasitas Minyak Jelantah di Bank Sampah Sukolilo tidak mencukupi (diajukan 10 kg, tersisa 4 kg).",
        "details": [
          { "jenisSampahId": 5, "namaJenis": "Minyak Jelantah", "dimintaKg": 10, "sisaKg": 4 }
        ]
      }
    }
    ```
  - Status bukan `DIAJUKAN` / klik ganda → `409 INVALID_STATUS_TRANSITION`.
- **`POST /api/setoran/:id/reject`** — body wajib `{ "alasan": "..." }` (`400` jika alasan kosong).
- **`POST /api/setoran/:id/complete`** — tanpa body (`409` jika bukan `DISETUJUI`).
- **`POST /api/setoran/:id/cancel`** — body wajib `{ "alasan": "..." }` (`409` jika bukan `DISETUJUI`).

---

## 6. Kapasitas & Pengangkutan Gudang (`/api/kapasitas`)

Batas angkut adalah stok fisik, yaitu `terisiKg - reservasiKg`. Penyelesaian mengubah reservasi menjadi stok fisik. Pembatalan melepas reservasi dan mengurangi terisiKg.
- **`GET /api/kapasitas?bankSampahId=...`** — daftar kapasitas gudang urut `bankSampah.nama asc`, `jenisSampah.nama asc`:
  ```json
  {
    "data": [
      {
        "id": 5,
        "bankSampahId": 1,
        "jenisSampahId": 5,
        "kapasitasMaksKg": 20,
        "terisiKg": 16,
        "reservasiKg": 3,
        "sisaKg": 4,
        "persenTerisi": 80,
        "updatedAt": "2026-11-30T05:56:00.000Z",
        "bankSampah": { "id": 1, "nama": "Bank Sampah Sukolilo", "aktif": true },
        "jenisSampah": { "id": 5, "nama": "Minyak Jelantah", "kategori": "MINYAK_JELANTAH", "poinPerKg": 400 }
      }
    ]
  }
  ```
- **`POST /api/kapasitas`** (`201 Created`) — body `{ "bankSampahId": 1, "jenisSampahId": 2, "kapasitasMaksKg": 100 }` (`terisiKg` awal `0`, duplikat kombinasi → `409 DUPLICATE_RECORD`).
- **`PUT /api/kapasitas/:id`** — body `{ "kapasitasMaksKg": 120 }` (`400` jika `< terisiKg`).
- **`POST /api/kapasitas/:id/angkut`** — body `{ "beratAngkutKg": 20 }`
  - Mengurangi `terisiKg` secara atomik (`WHERE "terisiKg" - "reservasiKg" >= $beratAngkutKg`).
  - Jika `beratAngkutKg <= 0` atau `> terisiKg - reservasiKg` → `400 INVALID_AMOUNT`.
  - Respons `data` memuat `id`, `bankSampahId`, `jenisSampahId`, `kapasitasMaksKg`, `terisiKg`, `reservasiKg`, `sisaKg`, dan `updatedAt`.

Pembacaan kapasitas tersedia untuk akun yang masuk; pembuatan, perubahan, dan pengangkutan khusus pengurus.

---

## 7. Master Data (`/api/bank-sampah`, `/api/jenis-sampah`, `/api/warga`)

Semua endpoint `/warga` khusus pengurus. Bank sampah dan jenis sampah dapat dibaca pengguna yang masuk; operasi tulis dan hapus khusus pengurus.

### 7.1 Bank Sampah (`/api/bank-sampah`)
- **`GET /api/bank-sampah?aktif=true|false`** → `{ "data": [{ "id", "nama", "kecamatan", "alamat", "aktif", "createdAt" }] }` (urut `nama asc`).
- **`POST /api/bank-sampah`** (`201 Created`) — body `{ "nama", "kecamatan", "alamat", "aktif"?: true }` (duplikat `nama` → `409 DUPLICATE_RECORD`).
- **`PUT /api/bank-sampah/:id`** — body parsial/penuh `{ "nama"?, "kecamatan"?, "alamat"?, "aktif"? }`.
- **`DELETE /api/bank-sampah/:id`** — ditolak `409 RELATION_CONFLICT` jika masih memiliki `Setoran` atau `KapasitasBankSampah`.

### 7.2 Jenis Sampah (`/api/jenis-sampah`)
- **`GET /api/jenis-sampah?kategori=...`** → `{ "data": [{ "id", "nama", "kategori", "poinPerKg", "createdAt" }] }` (urut `nama asc`).
- **`POST /api/jenis-sampah`** (`201 Created`) — body `{ "nama", "kategori", "poinPerKg" }` (`poinPerKg` integer `> 0`, duplikat `nama` → `409 DUPLICATE_RECORD`).
- **`PUT /api/jenis-sampah/:id`** — body `{ "nama"?, "kategori"?, "poinPerKg"? }` (tidak mengubah `poinPerKgSnapshot` setoran lama).
- **`DELETE /api/jenis-sampah/:id`** — ditolak `409 RELATION_CONFLICT` jika masih dipakai di `KapasitasBankSampah` atau `DetailSetoran`.

### 7.3 Warga (`/api/warga`)
- **`GET /api/warga`** → `{ "data": [{ "id", "nama", "noTelepon", "alamat", "saldoPoin", "createdAt" }] }` (urut `nama asc`).
- **`POST /api/warga`** (`201 Created`) — body `{ "nama", "noTelepon", "alamat" }` (`saldoPoin` selalu default `0`, input `saldoPoin` diabaikan; duplikat `noTelepon` → `409 DUPLICATE_RECORD`).
- **`PUT /api/warga/:id`** — body `{ "nama"?, "noTelepon"?, "alamat"? }` (`saldoPoin` tidak dapat diubah dari endpoint ini).
- **`DELETE /api/warga/:id`** — ditolak `409 RELATION_CONFLICT` jika warga masih memiliki setoran.

---

## 8. Dashboard Summary (`GET /api/dashboard/summary`)
Menerima filter yang sama dengan `GET /api/setoran` (`bankSampahId`, `status`, `metode`, `kategori`, `q`, `dateFrom`, `dateTo`) dan menghitung agregasi atas **seluruh data terfilter lintas halaman**:

Untuk warga, agregasi setoran dibatasi pada miliknya; pengurus melihat semua setoran yang cocok. `kapasitasBank` adalah informasi kapasitas umum: tanpa filter bank, memuat bank aktif; dengan `bankSampahId`, memuat kapasitas bank tersebut. Filter setoran lain tidak membatasi daftar kapasitas.

```json
{
  "data": {
    "ringkasan": {
      "totalSetoran": 20,
      "totalBeratKg": 148.5,
      "totalPoin": 45200,
      "menungguVerifikasi": 5
    },
    "perStatus": [
      { "status": "DIAJUKAN", "jumlah": 5, "totalBeratKg": 38.5 },
      { "status": "DISETUJUI", "jumlah": 4, "totalBeratKg": 31 },
      { "status": "SELESAI", "jumlah": 7, "totalBeratKg": 56 },
      { "status": "DITOLAK", "jumlah": 2, "totalBeratKg": 11 },
      { "status": "DIBATALKAN", "jumlah": 2, "totalBeratKg": 12 }
    ],
    "perKategori": [
      { "kategori": "PLASTIK", "totalBeratKg": 52, "totalPoin": 15600 }
    ],
    "kapasitasBank": [
      {
        "id": 5,
        "bankSampahId": 1,
        "namaBank": "Bank Sampah Sukolilo",
        "jenisSampahId": 5,
        "namaJenis": "Minyak Jelantah",
        "kategori": "MINYAK_JELANTAH",
        "kapasitasMaksKg": 20,
        "terisiKg": 16,
        "reservasiKg": 3,
        "sisaKg": 4,
        "persenTerisi": 80
      }
    ],
    "updatedAt": "2026-11-30T05:56:00.000Z"
  }
}
```
