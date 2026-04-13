# 📋 AbsensiPro - Sistem Absensi Karyawan

<div align="center">

![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Express.js](https://img.shields.io/badge/Express.js-000000?style=for-the-badge&logo=express&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white)

**Sistem manajemen absensi karyawan berbasis web yang modern dan lengkap.**

[Fitur](#-fitur-utama) • [Instalasi](#-instalasi) • [API Reference](#-api-reference) • [Deployment](#-deployment)

</div>

---

## 🌟 Fitur Utama

### 👨‍💼 Panel Admin
- **Dashboard** — Ringkasan statistik harian (hadir, izin/sakit, tidak hadir)
- **Kelola Karyawan** — Tambah, edit, hapus data karyawan
- **Kelola Absensi** — Lihat rekap absensi, set status (izin, sakit, alpha)
- **Kelola Shift** — Buat dan atur shift kerja (pagi, siang, malam, custom)
- **Request Shift** — Approve/reject permintaan pergantian shift dari karyawan
- **Reset Password** — Reset password karyawan dari panel admin
- **Reset Database** — Reset seluruh database ke kondisi awal

### 👷 Panel Karyawan
- **Clock In / Clock Out** — Absensi masuk dan pulang
- **Riwayat Absensi** — Lihat riwayat absensi pribadi dengan filter tanggal
- **Request Shift** — Ajukan permohonan pergantian shift kerja
- **Profil** — Edit profil dan ubah password

### 🖥️ Display Kiosk
- **Mode Display Kantor** — Tampilan layar besar untuk absensi di kantor
- **Clock In/Out via Display** — Karyawan bisa absen langsung dari display kantor
- **Real-time Clock** — Jam digital real-time
- **Filter Departemen** — Filter tampilan berdasarkan departemen

### 🔐 Keamanan
- **JWT Authentication** — Token-based authentication dengan expired 24 jam
- **Bcrypt Password Hashing** — Password di-hash dengan bcrypt (10 salt rounds)
- **Role-based Access** — Akses terpisah antara admin dan karyawan
- **CORS Enabled** — Cross-Origin Resource Sharing diaktifkan

---

## 📁 Struktur Proyek

```
Server Absen/
├── api/
│   └── index.js            # Serverless function untuk Vercel
├── public/
│   ├── index.html          # Halaman login
│   ├── register.html       # Halaman registrasi
│   ├── admin.html          # Dashboard admin
│   ├── karyawan.html       # Dashboard karyawan
│   └── display.html        # Display kiosk absensi
├── database.json           # Database JSON (file-based)
├── server.js               # Server Express.js (local development)
├── package.json            # Dependencies & scripts
├── vercel.json             # Konfigurasi deployment Vercel
└── .gitignore              # File yang diabaikan git
```

---

## 🚀 Instalasi

### Prasyarat
- [Node.js](https://nodejs.org/) v16 atau lebih baru
- [Git](https://git-scm.com/)

### Langkah Instalasi

1. **Clone repository**
   ```bash
   git clone https://github.com/callmezext/absensi-karyawan.git
   cd absensi-karyawan
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Jalankan server**
   ```bash
   npm start
   ```

4. **Buka browser**
   ```
   http://localhost:3000
   ```

---

## 🔑 Akun Default

| Role  | Email               | Password   |
|-------|---------------------|------------|
| Admin | `admin@company.com` | `admin123` |

> **Catatan:** Karyawan baru bisa mendaftar melalui halaman `/register` atau ditambahkan oleh admin.

---

## 📄 Halaman Aplikasi

| Route        | Deskripsi                          |
|--------------|------------------------------------|
| `/`          | Halaman login                      |
| `/register`  | Halaman registrasi karyawan baru   |
| `/admin`     | Dashboard admin                    |
| `/karyawan`  | Dashboard karyawan                 |
| `/display`   | Display kiosk absensi kantor       |

---

## 📡 API Reference

### Authentication

#### Register
```http
POST /api/auth/register
Content-Type: application/json

{
  "nama": "Nama Karyawan",
  "email": "email@example.com",
  "password": "password123",
  "departemen": "IT",
  "noTelpon": "08123456789",
  "shiftId": "SHF001"
}
```

#### Login
```http
POST /api/auth/login
Content-Type: application/json

{
  "email": "email@example.com",
  "password": "password123"
}
```
Response:
```json
{
  "message": "Login berhasil",
  "token": "eyJhbGciOiJIUzI1NiIs...",
  "user": { "id": "...", "nama": "...", "email": "...", "role": "..." },
  "employee": { ... }
}
```

---

### Karyawan (Employees)

> Semua endpoint di bawah memerlukan header: `Authorization: Bearer <token>`

| Method   | Endpoint                                    | Akses  | Deskripsi                     |
|----------|---------------------------------------------|--------|-------------------------------|
| `GET`    | `/api/employees`                            | All    | Daftar semua karyawan         |
| `POST`   | `/api/employees`                            | Admin  | Tambah karyawan baru          |
| `PUT`    | `/api/employees/:id`                        | Admin  | Update data karyawan          |
| `DELETE` | `/api/employees/:id`                        | Admin  | Hapus karyawan                |
| `PUT`    | `/api/admin/employees/:id/reset-password`   | Admin  | Reset password karyawan       |

---

### Absensi (Attendance)

| Method | Endpoint                  | Akses  | Deskripsi                        |
|--------|---------------------------|--------|----------------------------------|
| `GET`  | `/api/attendance`         | All    | Rekap absensi (filter tersedia)  |
| `POST` | `/api/attendance/clockin` | All    | Clock In                         |
| `POST` | `/api/attendance/clockout`| All    | Clock Out                        |
| `POST` | `/api/attendance/status`  | Admin  | Set status (izin/sakit/alpha)    |

**Query Parameters untuk GET `/api/attendance`:**
| Parameter    | Deskripsi                      |
|--------------|--------------------------------|
| `employeeId` | Filter berdasarkan ID karyawan |
| `tanggal`    | Filter tanggal spesifik        |
| `startDate`  | Tanggal mulai (range filter)   |
| `endDate`    | Tanggal akhir (range filter)   |

---

### Shift

| Method | Endpoint             | Akses  | Deskripsi            |
|--------|----------------------|--------|----------------------|
| `GET`  | `/api/shifts`        | All    | Daftar semua shift   |
| `POST` | `/api/shifts`        | Admin  | Tambah shift baru    |

---

### Shift Request

| Method | Endpoint                  | Akses  | Deskripsi                          |
|--------|---------------------------|--------|------------------------------------|
| `GET`  | `/api/shift-requests`     | All    | Daftar request shift               |
| `POST` | `/api/shift-requests`     | All    | Ajukan request pergantian shift    |
| `PUT`  | `/api/shift-requests/:id` | Admin  | Approve/reject request shift       |

---

### Profil

| Method | Endpoint          | Akses | Deskripsi          |
|--------|-------------------|-------|--------------------|
| `GET`  | `/api/me`         | All   | Lihat profil saya  |
| `PUT`  | `/api/me/profile` | All   | Update profil      |
| `PUT`  | `/api/me/password` | All  | Ubah password      |

---

### Dashboard & Admin

| Method | Endpoint                    | Akses | Deskripsi                    |
|--------|-----------------------------|-------|------------------------------|
| `GET`  | `/api/dashboard/stats`      | Admin | Statistik dashboard          |
| `POST` | `/api/admin/reset-database` | Admin | Reset database ke awal       |

---

### Display Kiosk (Tanpa Auth)

| Method | Endpoint                  | Deskripsi                        |
|--------|---------------------------|----------------------------------|
| `GET`  | `/api/display/employees`  | Daftar karyawan untuk display    |
| `POST` | `/api/display/clockin`    | Clock In via display kantor      |
| `POST` | `/api/display/clockout`   | Clock Out via display kantor     |

---

## 🗄️ Struktur Database

Database menggunakan file JSON (`database.json`) dengan struktur:

```json
{
  "users": [],
  "employees": [],
  "attendance": [],
  "shifts": [],
  "shiftRequests": []
}
```

### Schema

<details>
<summary><b>Users</b></summary>

| Field       | Type   | Deskripsi                        |
|-------------|--------|----------------------------------|
| `id`        | string | ID unik (prefix USR)            |
| `nama`      | string | Nama lengkap                     |
| `email`     | string | Email (unique)                   |
| `password`  | string | Password (bcrypt hash)           |
| `role`      | string | `admin` atau `karyawan`          |
| `createdAt` | string | Tanggal dibuat (ISO 8601)        |

</details>

<details>
<summary><b>Employees</b></summary>

| Field          | Type   | Deskripsi                          |
|----------------|--------|------------------------------------|
| `id`           | string | ID unik (prefix EMP)              |
| `userId`       | string | Referensi ke Users.id             |
| `nama`         | string | Nama lengkap                       |
| `departemen`   | string | Nama departemen                    |
| `email`        | string | Email karyawan                     |
| `noTelpon`     | string | Nomor telepon                      |
| `shiftId`      | string | Referensi ke Shifts.id            |
| `tanggalDaftar`| string | Tanggal registrasi (ISO 8601)      |
| `status`       | string | `aktif` atau `nonaktif`            |

</details>

<details>
<summary><b>Attendance</b></summary>

| Field        | Type   | Deskripsi                              |
|--------------|--------|----------------------------------------|
| `id`         | string | ID unik (prefix ATT)                  |
| `employeeId` | string | Referensi ke Employees.id             |
| `tanggal`    | string | Tanggal absensi (YYYY-MM-DD)           |
| `jamMasuk`   | string | Jam clock in (HH:MM)                   |
| `jamPulang`  | string | Jam clock out (HH:MM) atau `null`      |
| `status`     | string | `hadir`, `izin`, `sakit`, `alpha`      |
| `keterangan` | string | Catatan tambahan                        |
| `createdAt`  | string | Tanggal dibuat (ISO 8601)              |

</details>

<details>
<summary><b>Shifts</b></summary>

| Field        | Type   | Deskripsi                         |
|--------------|--------|-----------------------------------|
| `id`         | string | ID unik (prefix SHF)             |
| `nama`       | string | Nama shift                        |
| `jamMulai`   | string | Jam mulai shift (HH:MM)           |
| `jamSelesai` | string | Jam selesai shift (HH:MM)         |
| `warna`      | string | Warna hex untuk badge             |

</details>

<details>
<summary><b>Shift Requests</b></summary>

| Field             | Type   | Deskripsi                              |
|-------------------|--------|----------------------------------------|
| `id`              | string | ID unik (prefix SHR)                  |
| `employeeId`      | string | Referensi ke Employees.id             |
| `currentShiftId`  | string | Shift saat ini                         |
| `requestedShiftId`| string | Shift yang diminta                     |
| `alasan`          | string | Alasan pergantian shift                |
| `status`          | string | `pending`, `approved`, `rejected`      |
| `createdAt`       | string | Tanggal request (ISO 8601)             |

</details>

---

## ☁️ Deployment

### Deploy ke Vercel

1. Push repository ke GitHub
2. Buka [vercel.com](https://vercel.com) dan import repository
3. Vercel akan otomatis mendeteksi konfigurasi dari `vercel.json`
4. Klik **Deploy**

> **⚠️ Catatan:** Pada Vercel (serverless), database disimpan di `/tmp` dan bersifat **ephemeral** (data akan hilang saat cold start). Untuk production, disarankan menggunakan database eksternal seperti MongoDB atau PostgreSQL.

---

## 🛠️ Tech Stack

| Teknologi    | Kegunaan                     |
|-------------|------------------------------|
| **Node.js**  | Runtime JavaScript            |
| **Express.js** | Web framework               |
| **JWT**      | Token authentication          |
| **bcryptjs** | Password hashing              |
| **JSON File**| File-based database           |
| **HTML/CSS/JS** | Frontend (vanilla)         |
| **Vercel**   | Deployment platform           |

---

## 📱 Shift Default

| Shift       | Jam Mulai | Jam Selesai | Warna   |
|-------------|-----------|-------------|---------|
| Shift Pagi  | 07:00     | 15:00       | 🟡 Kuning |
| Shift Siang | 14:00     | 22:00       | 🔵 Biru   |
| Shift Malam | 22:00     | 06:00       | 🟣 Ungu   |

---

## 📝 Lisensi

Project ini dibuat untuk keperluan internal perusahaan.

---

<div align="center">

**Dibuat dengan ❤️ menggunakan Node.js & Express.js**

</div>
