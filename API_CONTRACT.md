# API Contract — Sort Depot

Kontrak JSON bersama untuk tim **Backend (`sort-depot-backend`)** dan **Frontend (`sort-depot-frontend`)**.

## Konvensi Global
- **Base URL lokal:** `http://localhost:3000/api`
- **Format sukses:** `{ "data": <object|array>, "meta": <optional object> }`
- **Format error:** `{ "error": { "code": "<STRING_CODE>", "message": "<pesan manusiawi>", "details": [] } }`
- **Tipe angka:** Seluruh kolom `Decimal` Prisma (`beratKg`, `totalBeratKg`, `kapasitasMaksKg`, `terisiKg`, `sisaKg`) **wajib dikonversi ke `Number`** sebelum dikirim ke JSON.
- **Format tanggal:** `jadwalTanggal` menggunakan string ISO tanggal `YYYY-MM-DD`.
- **Rumus poin (FE & BE identik):** `subtotalPoin = Math.round(Number(beratKg) * poinPerKg)`.
- **Sesi** Masuk lewat `POST /api/auth/login` atau daftar warga lewat `POST /api/auth/register`. API menerima cookie HttpOnly atau Bearer token. Peran dan aktor log mengikuti akun. `POST /api/auth/logout` mencabut sesi aktif.
- **Berat** Kilogram positif dengan maksimal dua desimal. Kapasitas terisi mencakup stok fisik dan reservasi untuk setoran DISETUJUI.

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
*(Jika `bankSampahId` tidak dikirim, `jenisSampah` mengembalikan array kosong `[]` atau daftar master tanpa kapasitas.)*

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
- `page` (int, default `1`), `limit` (int, default `5`, maks `50`)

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
      }
    ],
    "logSetoran": [
      {
        "id": 21,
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
- `PUT` hanya diizinkan saat status `DIAJUKAN` (selain itu `409 INVALID_STATUS_TRANSITION`).
- Validasi gagal (items kosong, `beratKg <= 0`, duplikat `jenisSampahId`, bank sampah nonaktif, jenis sampah tidak diterima bank sampah) → `400 VALIDATION_ERROR`.
- Warga sudah punya setoran `DIAJUKAN` di `bankSampahId` + `jadwalTanggal` sama → `409 DUPLICATE_SUBMISSION`.

---

## 5. Aksi Transisi Status (`POST /api/setoran/:id/<aksi>`)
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
        "sisaKg": 4,
        "persenTerisi": 80,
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

---

## 8. Master Data (`/api/bank-sampah`, `/api/jenis-sampah`, `/api/warga`)

### 8.1 Bank Sampah (`/api/bank-sampah`)
- **`GET /api/bank-sampah?aktif=true|false`** → `{ "data": [{ "id", "nama", "kecamatan", "alamat", "aktif", "createdAt" }] }` (urut `nama asc`).
- **`POST /api/bank-sampah`** (`201 Created`) — body `{ "nama", "kecamatan", "alamat", "aktif"?: true }` (duplikat `nama` → `409 DUPLICATE_RECORD`).
- **`PUT /api/bank-sampah/:id`** — body parsial/penuh `{ "nama"?, "kecamatan"?, "alamat"?, "aktif"? }`.
- **`DELETE /api/bank-sampah/:id`** — ditolak `409 RELATION_CONFLICT` jika masih memiliki `Setoran` atau `KapasitasBankSampah`.

### 8.2 Jenis Sampah (`/api/jenis-sampah`)
- **`GET /api/jenis-sampah?kategori=...`** → `{ "data": [{ "id", "nama", "kategori", "poinPerKg", "createdAt" }] }` (urut `nama asc`).
- **`POST /api/jenis-sampah`** (`201 Created`) — body `{ "nama", "kategori", "poinPerKg" }` (`poinPerKg` integer `> 0`, duplikat `nama` → `409 DUPLICATE_RECORD`).
- **`PUT /api/jenis-sampah/:id`** — body `{ "nama"?, "kategori"?, "poinPerKg"? }` (tidak mengubah `poinPerKgSnapshot` setoran lama).
- **`DELETE /api/jenis-sampah/:id`** — ditolak `409 RELATION_CONFLICT` jika masih dipakai di `KapasitasBankSampah` atau `DetailSetoran`.

### 8.3 Warga (`/api/warga`)
- **`GET /api/warga`** → `{ "data": [{ "id", "nama", "noTelepon", "alamat", "saldoPoin", "createdAt" }] }` (urut `nama asc`).
- **`POST /api/warga`** (`201 Created`) — body `{ "nama", "noTelepon", "alamat" }` (`saldoPoin` selalu default `0`, input `saldoPoin` diabaikan; duplikat `noTelepon` → `409 DUPLICATE_RECORD`).
- **`PUT /api/warga/:id`** — body `{ "nama"?, "noTelepon"?, "alamat"? }` (`saldoPoin` tidak dapat diubah dari endpoint ini).
- **`DELETE /api/warga/:id`** — ditolak `409 RELATION_CONFLICT` jika warga masih memiliki setoran.

---

## 7. Dashboard Summary (`GET /api/dashboard/summary`)
Menerima filter yang sama dengan `GET /api/setoran` (`bankSampahId`, `status`, `metode`, `kategori`, `q`, `dateFrom`, `dateTo`) dan menghitung agregasi atas **seluruh data terfilter lintas halaman**:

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
        "sisaKg": 4,
        "persenTerisi": 80
      }
    ],
    "updatedAt": "2026-11-30T05:56:00.000Z"
  }
}
```
