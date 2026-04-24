# 📋 DOKUMENTASI LENGKAP — AbsensiPro
## Sistem Absensi Karyawan (Employee Attendance System)

> **Versi**: 1.0.0  
> **Tech Stack**: Node.js + Express.js + MongoDB Atlas + Vanilla HTML/CSS/JS (Tailwind CDN)  
> **Deployment**: Vercel (Serverless)  
> **Tanggal Update**: 24 April 2026

---

## 📖 DAFTAR ISI

1. [Gambaran Umum](#1-gambaran-umum)
2. [Arsitektur Sistem](#2-arsitektur-sistem)
3. [Struktur Project](#3-struktur-project)
4. [Database Schema (7 Koleksi)](#4-database-schema-7-koleksi)
5. [API Endpoints](#5-api-endpoints)
6. [Halaman Frontend](#6-halaman-frontend)
7. [Fitur Utama](#7-fitur-utama)
8. [Sistem Autentikasi & Otorisasi](#8-sistem-autentikasi--otorisasi)
9. [Alur Kerja (Workflow)](#9-alur-kerja-workflow)
10. [Deployment & Konfigurasi](#10-deployment--konfigurasi)
11. [Panduan Development](#11-panduan-development)
12. [Troubleshooting](#12-troubleshooting)

---

## 1. GAMBARAN UMUM

**AbsensiPro** adalah sistem absensi karyawan berbasis web yang memungkinkan:
- **Karyawan** melakukan clock in/out, mengajukan izin/sakit/ganti shift
- **Admin** mengelola karyawan, shift, attendance, approve/reject request, posting pengumuman
- **Display Kiosk** sebagai terminal absensi mandiri di kantor

### Aktor Sistem

| Aktor | Role | Akses |
|---|---|---|
| **Administrator** | `admin` | Full access ke semua fitur manajemen. **Tidak memiliki** data employee, shift, atau attendance |
| **Karyawan** | `karyawan` | Clock in/out, lihat riwayat, ajukan request, edit profil |
| **Display (Kiosk)** | Publik | Terminal mandiri untuk clock in/out via password |

### Aturan Bisnis Penting

- Admin **HANYA** ada di tabel `users` (role: admin). Admin **tidak punya** record di `employees`, tidak memiliki shift, dan tidak melakukan clock in/out
- Karyawan memiliki record di `users` (role: karyawan) **DAN** di `employees`
- `cuti` sudah **digabungkan** ke dalam `izin`. Jadi hanya ada 2 tipe leave: `izin` dan `sakit`
- Semua pengajuan (izin, sakit, ganti shift) disimpan di **satu tabel** `requests`

---

## 2. ARSITEKTUR SISTEM

```
┌──────────────────────────────────────────────────────┐
│                    CLIENT (Browser)                   │
│                                                      │
│  ┌──────────┐ ┌───────────┐ ┌──────────┐ ┌────────┐ │
│  │index.html│ │admin.html │ │karyawan  │ │display │ │
│  │(Login)   │ │(Dashboard)│ │.html     │ │.html   │ │
│  └────┬─────┘ └─────┬─────┘ └────┬─────┘ └───┬────┘ │
│       │             │            │            │      │
└───────┼─────────────┼────────────┼────────────┼──────┘
        │             │            │            │
        ▼             ▼            ▼            ▼
┌──────────────────────────────────────────────────────┐
│               SERVER (Express.js)                     │
│                                                      │
│  ┌────────────────────────────────────────────────┐  │
│  │              Middleware Layer                   │  │
│  │  • CORS  • JSON Parser  • Static Files        │  │
│  │  • JWT Auth  • Admin Only                     │  │
│  └────────────────────────────────────────────────┘  │
│                                                      │
│  ┌────────────────────────────────────────────────┐  │
│  │              Route Handlers                    │  │
│  │  /api/auth/*        → Login, Register         │  │
│  │  /api/employees/*   → CRUD Karyawan           │  │
│  │  /api/attendance/*  → Clock In/Out, Status    │  │
│  │  /api/shifts/*      → Kelola Shift            │  │
│  │  /api/requests/*    → Izin/Sakit/Ganti Shift  │  │
│  │  /api/announcements → Pengumuman              │  │
│  │  /api/audit-logs    → Log Aktivitas           │  │
│  │  /api/display/*     → Display Kiosk           │  │
│  └────────────────────────────────────────────────┘  │
│                                                      │
│  ┌────────────────────────────────────────────────┐  │
│  │          Database Layer (lib/mongodb.js)        │  │
│  │  • Single-document pattern                     │  │
│  │  • readDB() / writeDB()                       │  │
│  └─────────────────────┬──────────────────────────┘  │
└────────────────────────┼─────────────────────────────┘
                         │
                         ▼
              ┌─────────────────────┐
              │   MongoDB Atlas     │
              │   (Cloud Database)  │
              │                     │
              │   db: absensi-      │
              │       karyawan      │
              │   collection:       │
              │       dbstates      │
              │   doc _id: "main"   │
              └─────────────────────┘
```

### Pola Database: Single-Document Pattern

Seluruh state aplikasi disimpan dalam **satu dokumen MongoDB** dengan `_id: "main"`. Dokumen ini berisi 7 array yang merepresentasikan 7 "tabel":

```json
{
  "_id": "main",
  "users": [...],
  "employees": [...],
  "attendance": [...],
  "shifts": [...],
  "requests": [...],
  "announcements": [...],
  "auditLogs": [...]
}
```

**Keuntungan**: Sederhana, satu read/write, cocok untuk skala kecil-menengah.  
**Kekurangan**: Tidak optimal untuk data sangat besar (>10MB per dokumen).

---

## 3. STRUKTUR PROJECT

```
Server Absen/
├── 📄 server.js              # Entry point utama (Express server + semua route)
├── 📄 package.json            # Dependencies & scripts
├── 📄 database.json           # Backup/template data (tidak dipakai langsung)
├── 📄 vercel.json             # Konfigurasi deployment Vercel
├── 📄 .env                    # Environment variables (MONGODB_URI, JWT_SECRET)
├── 📄 .gitignore              # Git ignore rules
├── 📄 README.md               # README project
├── 📄 DOKUMENTASI.md          # ← File ini
│
├── 📁 lib/
│   └── 📄 mongodb.js          # Database layer (schema, connect, read, write)
│
├── 📁 api/
│   └── 📄 index.js            # Vercel serverless function (mirror server.js)
│
├── 📁 public/                 # Frontend HTML files
│   ├── 📄 index.html          # Halaman Login
│   ├── 📄 register.html       # Halaman Registrasi Karyawan
│   ├── 📄 admin.html          # Dashboard Admin
│   ├── 📄 karyawan.html       # Dashboard Karyawan
│   └── 📄 display.html        # Display Kiosk (Terminal Absensi)
│
└── 📁 diagrams/               # Dokumentasi tambahan
    ├── 📄 penjelasan.html     # Dokumentasi visual interaktif
    ├── 📄 dbdiagram-simplified.dbml  # Schema DBML
    └── 📄 script-presentasi-pdm.md   # Script presentasi
```

---

## 4. DATABASE SCHEMA (7 KOLEKSI)

### 4.1 `users` — Tabel Pengguna

Menyimpan kredensial login untuk **semua** pengguna (admin + karyawan).

| Field | Tipe | Keterangan |
|---|---|---|
| `id` | String | Primary key (prefix: `USR`) |
| `nama` | String | Nama lengkap |
| `email` | String | Email (unique, untuk login) |
| `password` | String | Password ter-hash (bcrypt) |
| `role` | String | `admin` atau `karyawan` |
| `createdAt` | String (ISO) | Timestamp pembuatan akun |

**Contoh:**
```json
{
  "id": "USRADMIN001",
  "nama": "Administrator",
  "email": "admin@company.com",
  "password": "$2a$10$...",
  "role": "admin",
  "createdAt": "2026-04-13T12:05:30.417Z"
}
```

---

### 4.2 `employees` — Tabel Karyawan

Data profil karyawan. **Admin tidak memiliki record di sini.**

| Field | Tipe | Keterangan |
|---|---|---|
| `id` | String | Primary key (prefix: `EMP`) |
| `userId` | String | FK → `users.id` |
| `nama` | String | Nama karyawan |
| `departemen` | String | Nama departemen (misal: IT, HR, Marketing) |
| `email` | String | Email karyawan |
| `noTelpon` | String | Nomor telepon |
| `shiftId` | String | FK → `shifts.id` (shift aktif saat ini) |
| `tanggalDaftar` | String (ISO) | Tanggal registrasi |
| `status` | String | `aktif` atau `nonaktif` |

**Relasi**: `employees.userId` → `users.id` (1:1)  
**Relasi**: `employees.shiftId` → `shifts.id` (N:1)

---

### 4.3 `shifts` — Tabel Shift Kerja

Definisi semua shift yang tersedia.

| Field | Tipe | Keterangan |
|---|---|---|
| `id` | String | Primary key (prefix: `SHF`) |
| `nama` | String | Nama shift (misal: Shift Pagi) |
| `jamMulai` | String | Format HH:MM (misal: `07:00`) |
| `jamSelesai` | String | Format HH:MM (misal: `15:00`) |
| `warna` | String | Hex color untuk UI (misal: `#F59E0B`) |

**Default Shifts:**

| ID | Nama | Jam Mulai | Jam Selesai | Warna |
|---|---|---|---|---|
| SHF001 | Shift Pagi | 07:00 | 15:00 | 🟡 #F59E0B |
| SHF002 | Shift Siang | 14:00 | 22:00 | 🔵 #3B82F6 |
| SHF003 | Shift Malam | 22:00 | 06:00 | 🟣 #8B5CF6 |

---

### 4.4 `attendance` — Tabel Absensi

Record kehadiran harian karyawan.

| Field | Tipe | Keterangan |
|---|---|---|
| `id` | String | Primary key (prefix: `ATT`) |
| `employeeId` | String | FK → `employees.id` |
| `tanggal` | String | Format YYYY-MM-DD |
| `jamMasuk` | String | Format HH:MM atau `"-"` jika izin/sakit |
| `jamPulang` | String \| null | Format HH:MM, null jika belum clock out |
| `status` | String | `hadir`, `izin`, `sakit`, `tidak_hadir` |
| `telatMenit` | Number | Jumlah menit keterlambatan |
| `lemburMenit` | Number | Jumlah menit lembur |
| `keterangan` | String | Catatan tambahan |
| `createdAt` | String (ISO) | Timestamp record dibuat |

**Status yang valid:** `hadir`, `izin`, `sakit`, `tidak_hadir`

**Catatan:** Record dengan status `izin`/`sakit` dibuat otomatis ketika admin meng-approve request izin/sakit.

---

### 4.5 `requests` — Tabel Pengajuan (Unified)

Menyimpan **semua** jenis pengajuan dari karyawan dalam satu tabel.

| Field | Tipe | Keterangan |
|---|---|---|
| `id` | String | Primary key (prefix: `REQ`) |
| `employeeId` | String | FK → `employees.id` |
| `tipe` | String | `izin`, `sakit`, atau `ganti_shift` |
| `tanggalMulai` | String | Tanggal mulai (YYYY-MM-DD) |
| `tanggalSelesai` | String | Tanggal selesai (YYYY-MM-DD) |
| `jumlahHari` | Number | Durasi hari (auto-calculated) |
| `alasan` | String | Alasan pengajuan |
| `currentShiftId` | String \| null | FK → `shifts.id` (hanya untuk ganti_shift) |
| `requestedShiftId` | String \| null | FK → `shifts.id` (hanya untuk ganti_shift) |
| `status` | String | `pending`, `approved`, `rejected` |
| `createdAt` | String (ISO) | Timestamp pengajuan |

**Tipe Request:**

| Tipe | Field yang Digunakan | Efek jika Approved |
|---|---|---|
| `izin` | tanggalMulai, tanggalSelesai, alasan | Auto-create attendance record (status: izin) |
| `sakit` | tanggalMulai, tanggalSelesai, alasan | Auto-create attendance record (status: sakit) |
| `ganti_shift` | requestedShiftId, currentShiftId, alasan | Update employee.shiftId |

---

### 4.6 `announcements` — Tabel Pengumuman

Pengumuman dari admin untuk seluruh karyawan.

| Field | Tipe | Keterangan |
|---|---|---|
| `id` | String | Primary key (prefix: `ANN`) |
| `judul` | String | Judul pengumuman |
| `isi` | String | Isi/konten pengumuman |
| `prioritas` | String | `normal`, `penting`, `urgent` |
| `author` | String | Nama admin yang posting |
| `createdAt` | String (ISO) | Timestamp posting |

---

### 4.7 `auditLogs` — Tabel Log Audit

Mencatat semua aksi penting dalam sistem (max 500 record).

| Field | Tipe | Keterangan |
|---|---|---|
| `id` | String | Primary key (prefix: `LOG`) |
| `userId` | String | FK → `users.id` (pelaku aksi) |
| `userName` | String | Nama pelaku aksi |
| `action` | String | Kode aksi (lihat tabel di bawah) |
| `detail` | String | Deskripsi aksi |
| `timestamp` | String (ISO) | Waktu aksi |

**Kode Aksi (Action Codes):**

| Action Code | Deskripsi |
|---|---|
| `LOGIN` | User login ke sistem |
| `REGISTER` | Karyawan baru mendaftar |
| `CLOCK_IN` | Karyawan clock in via dashboard |
| `CLOCK_OUT` | Karyawan clock out via dashboard |
| `CLOCK_IN_DISPLAY` | Karyawan clock in via display kiosk |
| `CLOCK_OUT_DISPLAY` | Karyawan clock out via display kiosk |
| `REQUEST_SUBMIT` | Karyawan submit request (izin/sakit/ganti_shift) |
| `REQUEST_APPROVED` | Admin approve request |
| `REQUEST_REJECTED` | Admin reject request |
| `ADD_EMPLOYEE` | Admin menambahkan karyawan |
| `EDIT_EMPLOYEE` | Admin mengedit data karyawan |
| `DELETE_EMPLOYEE` | Admin menghapus karyawan |
| `ADD_SHIFT` | Admin menambahkan shift baru |
| `SET_STATUS` | Admin set status absensi manual |
| `ADD_ANNOUNCEMENT` | Admin memposting pengumuman |
| `DELETE_ANNOUNCEMENT` | Admin menghapus pengumuman |
| `EXPORT_CSV` | Admin export laporan CSV |
| `CHANGE_PASSWORD` | User mengubah password sendiri |
| `RESET_PASSWORD` | Admin mereset password karyawan |
| `UPDATE_PROFILE` | User memperbarui profil |
| `RESET_DB` | Admin reset database |

---

### Diagram Relasi (ERD)

```
┌─────────┐       ┌────────────┐       ┌─────────┐
│  USERS  │──1:1──│ EMPLOYEES  │──N:1──│  SHIFTS │
│         │       │            │       │         │
│ id (PK) │       │ id (PK)    │       │ id (PK) │
│ nama    │       │ userId(FK) │       │ nama    │
│ email   │       │ nama       │       │ jamMulai│
│ password│       │ departemen │       │ jamSelesai│
│ role    │       │ shiftId(FK)│       │ warna   │
└─────────┘       │ status     │       └────┬────┘
                  └──────┬─────┘            │
                         │                  │
          ┌──────────────┼──────────────────┘
          │              │
    ┌─────┴──────┐  ┌────┴──────┐
    │ ATTENDANCE │  │ REQUESTS  │
    │            │  │           │
    │ id (PK)    │  │ id (PK)   │
    │ employeeId │  │ employeeId│
    │ tanggal    │  │ tipe      │
    │ jamMasuk   │  │ status    │
    │ jamPulang  │  │ currentShiftId │
    │ status     │  │ requestedShiftId│
    │ telatMenit │  └───────────┘
    │ lemburMenit│
    └────────────┘

┌──────────────┐    ┌────────────┐
│ANNOUNCEMENTS │    │ AUDIT LOGS │
│              │    │            │
│ id (PK)      │    │ id (PK)    │
│ judul        │    │ userId(FK) │
│ isi          │    │ action     │
│ prioritas    │    │ detail     │
│ author       │    │ timestamp  │
└──────────────┘    └────────────┘
```

---

## 5. API ENDPOINTS

### 5.1 Authentication

| Method | Endpoint | Auth | Deskripsi |
|---|---|---|---|
| `POST` | `/api/auth/register` | ❌ | Registrasi karyawan baru |
| `POST` | `/api/auth/login` | ❌ | Login (mendapatkan JWT token) |

#### POST `/api/auth/register`
```json
// Request Body
{
  "nama": "John Doe",
  "email": "john@company.com",
  "password": "mypassword",
  "departemen": "IT",
  "noTelpon": "081234567890",
  "shiftId": "SHF001"
}
// Response 200
{ "message": "Registrasi berhasil", "userId": "USRXXX..." }
```

#### POST `/api/auth/login`
```json
// Request Body
{ "email": "admin@company.com", "password": "admin123" }
// Response 200
{
  "message": "Login berhasil",
  "token": "eyJhbGci...",
  "user": { "id": "USRADMIN001", "nama": "Administrator", "email": "admin@company.com", "role": "admin" },
  "employee": null  // null untuk admin
}
```

---

### 5.2 Employees (Admin Only kecuali GET)

| Method | Endpoint | Auth | Admin | Deskripsi |
|---|---|---|---|---|
| `GET` | `/api/employees` | ✅ | ❌ | List semua karyawan + info shift + attendance hari ini |
| `POST` | `/api/employees` | ✅ | ✅ | Tambah karyawan baru |
| `PUT` | `/api/employees/:id` | ✅ | ✅ | Edit data karyawan |
| `DELETE` | `/api/employees/:id` | ✅ | ✅ | Hapus karyawan (beserta user & attendance-nya) |

#### POST `/api/employees` (Admin tambah karyawan)
```json
// Request Body
{
  "nama": "Jane Smith",
  "email": "jane@company.com",
  "password": "karyawan123",  // optional, default: karyawan123
  "departemen": "Marketing",
  "noTelpon": "081234567890",
  "shiftId": "SHF002"
}
```

#### PUT `/api/employees/:id` (Admin edit karyawan)
```json
// Request Body (semua field optional)
{
  "nama": "Jane Updated",
  "departemen": "HR",
  "noTelpon": "089876543210",
  "shiftId": "SHF001",
  "status": "nonaktif"
}
```

---

### 5.3 Attendance

| Method | Endpoint | Auth | Admin | Deskripsi |
|---|---|---|---|---|
| `GET` | `/api/attendance` | ✅ | ❌ | Query attendance (filter: employeeId, tanggal, startDate, endDate) |
| `POST` | `/api/attendance/clockin` | ✅ | ❌ | Karyawan clock in |
| `POST` | `/api/attendance/clockout` | ✅ | ❌ | Karyawan clock out |
| `POST` | `/api/attendance/status` | ✅ | ✅ | Admin set status manual |

#### GET `/api/attendance?employeeId=EMP001&startDate=2026-04-01&endDate=2026-04-30`
Response: Array of attendance records, diperkaya dengan data employee + shift + kalkulasi telat/lembur.

#### POST `/api/attendance/clockin`
```json
// Response 200
{
  "message": "Clock In berhasil",
  "jamMasuk": "07:15",
  "attendanceId": "ATTXXX...",
  "telatMenit": 15
}
```

#### POST `/api/attendance/status` (Admin set manual)
```json
// Request Body
{
  "employeeId": "EMP001",
  "tanggal": "2026-04-24",  // optional, default: hari ini
  "status": "sakit",
  "keterangan": "Sakit demam"
}
```

---

### 5.4 Shifts

| Method | Endpoint | Auth | Admin | Deskripsi |
|---|---|---|---|---|
| `GET` | `/api/shifts` | ✅ | ❌ | List semua shift |
| `POST` | `/api/shifts` | ✅ | ✅ | Tambah shift baru |

---

### 5.5 Requests (Unified)

| Method | Endpoint | Auth | Admin | Deskripsi |
|---|---|---|---|---|
| `GET` | `/api/requests` | ✅ | ❌ | List semua request (filter: `?tipe=izin`) |
| `POST` | `/api/requests` | ✅ | ❌ | Submit request baru |
| `PUT` | `/api/requests/:id` | ✅ | ✅ | Approve/reject request |

#### POST `/api/requests` — Submit Izin/Sakit
```json
{
  "tipe": "izin",          // atau "sakit"
  "tanggalMulai": "2026-04-25",
  "tanggalSelesai": "2026-04-26",
  "alasan": "Acara keluarga"
}
```

#### POST `/api/requests` — Submit Ganti Shift
```json
{
  "tipe": "ganti_shift",
  "requestedShiftId": "SHF002",
  "alasan": "Butuh shift siang untuk kuliah malam"
}
```

#### PUT `/api/requests/:id` — Admin Approve/Reject
```json
{ "status": "approved" }   // atau "rejected"
```

**Efek Approve:**
- `izin`/`sakit` → Auto-create attendance records dengan status yang sesuai untuk setiap hari dalam range tanggal
- `ganti_shift` → Update `employees.shiftId` ke shift yang diminta

---

### 5.6 Announcements

| Method | Endpoint | Auth | Admin | Deskripsi |
|---|---|---|---|---|
| `GET` | `/api/announcements` | ✅ | ❌ | List pengumuman (sorted: terbaru dulu) |
| `POST` | `/api/announcements` | ✅ | ✅ | Posting pengumuman baru |
| `DELETE` | `/api/announcements/:id` | ✅ | ✅ | Hapus pengumuman |

```json
// POST /api/announcements
{
  "judul": "Libur Nasional",
  "isi": "Tanggal 1 Mei kantor tutup",
  "prioritas": "penting"  // normal | penting | urgent
}
```

---

### 5.7 Dashboard & Utility

| Method | Endpoint | Auth | Admin | Deskripsi |
|---|---|---|---|---|
| `GET` | `/api/dashboard/stats` | ✅ | ✅ | Statistik dashboard (hadir, telat, lembur, trend mingguan, per-departemen) |
| `GET` | `/api/audit-logs` | ✅ | ✅ | Log audit (filter: `?limit=50`) |
| `GET` | `/api/export/attendance` | ✅ | ✅ | Export attendance ke CSV |
| `GET` | `/api/me` | ✅ | ❌ | Profil user yang sedang login |
| `PUT` | `/api/me/profile` | ✅ | ❌ | Update profil sendiri |
| `PUT` | `/api/me/password` | ✅ | ❌ | Ganti password sendiri |

---

### 5.8 Admin Management

| Method | Endpoint | Auth | Admin | Deskripsi |
|---|---|---|---|---|
| `PUT` | `/api/admin/employees/:id/reset-password` | ✅ | ✅ | Reset password karyawan |
| `POST` | `/api/admin/reset-database` | ✅ | ✅ | Reset database ke kondisi awal |

---

### 5.9 Display Kiosk (Publik — Tanpa Auth)

| Method | Endpoint | Auth | Deskripsi |
|---|---|---|---|
| `GET` | `/api/display/employees` | ❌ | List karyawan aktif untuk display |
| `POST` | `/api/display/clockin` | ❌ | Clock in via display (verifikasi dengan password) |
| `POST` | `/api/display/clockout` | ❌ | Clock out via display (verifikasi dengan password) |

```json
// POST /api/display/clockin atau clockout
{
  "employeeId": "EMP001",
  "password": "karyawan123"
}
```

---

## 6. HALAMAN FRONTEND

### 6.1 `index.html` — Halaman Login

- Form login dengan email & password
- Redirect otomatis berdasarkan role:
  - Admin → `/admin`
  - Karyawan → `/karyawan`
- Three.js animated background
- Glassmorphism UI design

### 6.2 `register.html` — Registrasi Karyawan

- Form registrasi: nama, email, password, departemen, no telepon, pilih shift
- Validasi client-side (email format, password min 6 char)
- Auto-redirect ke login setelah berhasil

### 6.3 `admin.html` — Dashboard Admin

Tab/menu yang tersedia:

| Tab | Fitur |
|---|---|
| **Dashboard** | Statistik real-time (hadir, telat, lembur), chart mingguan, breakdown per departemen, attendance hari ini |
| **Karyawan** | CRUD karyawan, reset password, edit shift/departemen |
| **Absensi** | Riwayat absensi (filter tanggal), export CSV, set status manual |
| **Shift** | Daftar shift, tambah shift baru |
| **Requests** | Semua pengajuan (izin/sakit/ganti shift) dengan filter, approve/reject |
| **Pengumuman** | CRUD pengumuman (normal/penting/urgent) |
| **Audit Log** | Log aktivitas sistem (500 terakhir) |
| **Reset Database** | Reset ke kondisi awal (hati-hati!) |

### 6.4 `karyawan.html` — Dashboard Karyawan

Tab/menu yang tersedia:

| Tab | Fitur |
|---|---|
| **Dashboard** | Live clock, clock in/out, info shift, statistik personal, riwayat absensi |
| **Info** | Daftar pengumuman dari admin |
| **Izin** | Ajukan izin/sakit, lihat riwayat pengajuan |
| **Profil** | Data profil, edit profil, ganti password, request ganti shift, riwayat request shift |

### 6.5 `display.html` — Display Kiosk

- Terminal absensi mandiri untuk dipasang di kantor
- Karyawan pilih nama → masukkan password → clock in/out
- Filter per departemen
- Tampilan waktu besar (clock)

---

## 7. FITUR UTAMA

### 7.1 Deteksi Keterlambatan (Late Detection)

Sistem otomatis menghitung menit keterlambatan saat clock in:

```
telat = jamMasuk - shift.jamMulai
Contoh: Clock in 07:15, Shift Pagi mulai 07:00 → Telat 15 menit
```

### 7.2 Deteksi Lembur (Overtime Detection)

Sistem otomatis menghitung lembur saat clock out:

```
lembur = jamPulang - shift.jamSelesai
Contoh: Clock out 16:30, Shift Pagi selesai 15:00 → Lembur 90 menit
```

Khusus **shift malam** yang melewati tengah malam, ada penanganan khusus untuk kalkulasi yang benar.

### 7.3 Auto-Attendance dari Request

Ketika admin **approve** request izin/sakit:
- Sistem otomatis membuat record attendance untuk setiap hari dalam range tanggal
- Status attendance diset sesuai tipe request (`izin` atau `sakit`)
- Jika sudah ada attendance di tanggal tersebut, statusnya di-update

### 7.4 Export CSV

Admin bisa export data attendance ke file CSV dengan filter:
- Range tanggal (startDate, endDate)
- Departemen
- Kolom: Tanggal, Nama, Email, Departemen, Shift, Jam Masuk, Jam Pulang, Status, Telat, Lembur, Durasi Kerja, Keterangan

### 7.5 Audit Trail

Semua aksi penting dicatat ke `auditLogs`:
- Login, register, clock in/out
- CRUD karyawan, shift, pengumuman
- Submit/approve/reject request
- Export CSV, reset database, ganti password

Log dibatasi **max 500 record** (otomatis trim yang lama).

### 7.6 Dark/Light Mode

Semua halaman frontend mendukung toggle dark mode ↔ light mode, disimpan di `localStorage`.

---

## 8. SISTEM AUTENTIKASI & OTORISASI

### JWT Token

- Algorithm: HS256
- Expiry: 24 jam
- Payload: `{ id, email, role, nama }`
- Secret: dari env `JWT_SECRET` (default: `absen-karyawan-secret-key-2026`)

### Middleware

```javascript
// authMiddleware — wajib untuk semua /api/* kecuali auth & display
// Cek header: Authorization: Bearer <token>

// adminOnly — hanya user dengan role "admin"
// Digunakan pada: POST/PUT/DELETE employees, shifts, announcements, requests (approve), dll
```

### Password Hashing

- Library: bcryptjs
- Salt rounds: 10
- Default password karyawan (jika tidak diisi): `karyawan123`
- Default password admin: `admin123`

---

## 9. ALUR KERJA (WORKFLOW)

### 9.1 Alur Clock In/Out (Karyawan)

```
Karyawan Login → Dashboard
    │
    ├── Klik "Clock In"
    │   └── POST /api/attendance/clockin
    │       ├── Cek: sudah clock in hari ini? → Error
    │       ├── Hitung keterlambatan
    │       ├── Buat record attendance (status: hadir)
    │       └── Catat audit log
    │
    └── Klik "Clock Out"
        └── POST /api/attendance/clockout
            ├── Cek: sudah clock in? → Error jika belum
            ├── Cek: sudah clock out? → Error jika sudah
            ├── Hitung lembur
            ├── Update record attendance
            └── Catat audit log
```

### 9.2 Alur Pengajuan Izin/Sakit

```
Karyawan
    │
    ├── Buka tab "Izin" → Klik "Ajukan Baru"
    │   └── Isi form (tipe, tanggal mulai/selesai, alasan)
    │       └── POST /api/requests (tipe: izin/sakit)
    │
    ▼
Admin (Tab "Requests")
    │
    ├── Lihat request pending
    ├── Klik "Approve"
    │   └── PUT /api/requests/:id (status: approved)
    │       └── Auto-create attendance records (status: izin/sakit)
    │
    └── Klik "Reject"
        └── PUT /api/requests/:id (status: rejected)
```

### 9.3 Alur Ganti Shift

```
Karyawan (Dashboard → Info Shift → "Request Ganti Shift")
    │
    ├── Pilih shift baru → Isi alasan
    │   └── POST /api/requests (tipe: ganti_shift)
    │
    ▼
Admin (Tab "Requests" → filter "Ganti Shift")
    │
    ├── Approve → employee.shiftId diupdate otomatis
    └── Reject → tidak ada perubahan
```

---

## 10. DEPLOYMENT & KONFIGURASI

### 10.1 Environment Variables (.env)

```env
MONGODB_URI=mongodb+srv://user:pass@cluster.mongodb.net/?retryWrites=true&w=majority
JWT_SECRET=absen-karyawan-secret-key-2026
```

### 10.2 Lokal Development

```bash
# Install dependencies
npm install

# Jalankan server
npm start
# atau
node server.js

# Akses di browser
# http://localhost:3000
```

### 10.3 Deploy ke Vercel

Project sudah dikonfigurasi untuk Vercel:

- `vercel.json` — routing rules
- `api/index.js` — serverless function (mirror dari server.js)

```bash
# Deploy
vercel deploy

# Production
vercel deploy --prod
```

**Routing di Vercel:**
| Path | Destination |
|---|---|
| `/` | `public/index.html` |
| `/admin` | `public/admin.html` |
| `/karyawan` | `public/karyawan.html` |
| `/display` | `public/display.html` |
| `/register` | `public/register.html` |
| `/api/*` | `api/index.js` (serverless) |

### 10.4 Akun Default

| Role | Email | Password |
|---|---|---|
| Admin | `admin@company.com` | `admin123` |

---

## 11. PANDUAN DEVELOPMENT

### 11.1 Menambah Route API Baru

1. Buka `server.js`
2. Tambahkan route di section yang sesuai:
```javascript
app.get('/api/my-route', authMiddleware, async (req, res) => {
  try {
    const db = await readDB();
    // ... logic
    res.json({ data });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});
```
3. Jangan lupa tambahkan audit log jika aksi penting:
```javascript
addAuditLog(db, req.user.id, req.user.nama, 'ACTION_CODE', 'detail aksi');
```

### 11.2 Menambah Field ke Database

1. Update schema di `lib/mongodb.js` → `DbStateSchema`
2. Update default data di `getDefaultDB()`
3. Update reset database di `server.js`
4. Jangan lupa handle backward-compatibility di `readDB()`:
```javascript
if (!doc.newField) doc.newField = [];
```

### 11.3 ID Generation

Semua ID menggunakan format: `PREFIX` + `timestamp(base36)` + `random(4char)`

```javascript
generateId('USR')  // → "USRMO7CP9S3QB6K"
generateId('EMP')  // → "EMPMO7CP9S3GT57"
generateId('ATT')  // → "ATTMO8DKF2PQR4X"
generateId('REQ')  // → "REQMO9ABC1DEF2G"
```

| Prefix | Entity |
|---|---|
| `USR` | Users |
| `EMP` | Employees |
| `ATT` | Attendance |
| `SHF` | Shifts |
| `REQ` | Requests |
| `ANN` | Announcements |
| `LOG` | Audit Logs |

### 11.4 Frontend API Call Pattern

Semua halaman frontend menggunakan helper function yang sama:

```javascript
const token = localStorage.getItem('token');
const API = (url, opts = {}) => fetch(url, {
  ...opts,
  headers: {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
    ...opts.headers
  }
});

// Usage
const res = await API('/api/employees');
const data = await res.json();
```

---

## 12. TROUBLESHOOTING

### MongoDB Connection Error
```
Error: MONGODB_URI tidak ditemukan di environment variables
```
**Solusi**: Pastikan file `.env` ada dan berisi `MONGODB_URI` yang valid.

### Token Tidak Valid
```json
{ "error": "Token tidak valid" }
```
**Solusi**: Token expired (24 jam). Login ulang.

### "Email sudah terdaftar"
**Solusi**: Email harus unique. Gunakan email berbeda atau hapus user lama dulu.

### "Anda sudah clock in hari ini"
**Solusi**: Setiap karyawan hanya bisa clock in **1x per hari**. Clock out dulu sebelum besok clock in lagi.

### Data Lama Masih Ada Setelah Update Schema
**Solusi**: Klik **Reset Database** di admin panel untuk membersihkan data lama dan mengaplikan schema baru.

### Display Kiosk: "Password Salah"
**Solusi**: Password yang digunakan di display kiosk adalah **password login** karyawan, bukan PIN khusus.

---

## 📝 CATATAN AKHIR

- Sistem ini menggunakan **single-document pattern** di MongoDB, cocok untuk skala kecil-menengah (<100 karyawan)
- Untuk scale-up, pertimbangkan migrasi ke **multi-collection** dengan Mongoose models terpisah
- Backup data bisa dilakukan langsung dari **MongoDB Atlas Dashboard** → Collections → Export
- Semua waktu disimpan dalam **UTC (ISO 8601)**. Konversi ke waktu lokal dilakukan di client-side

---

*Dokumentasi ini terakhir diperbarui pada 24 April 2026.*
