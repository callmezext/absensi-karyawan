# 🎤 Script Presentasi — Database / Physical Data Model (PDM)

> Gunakan script ini sambil menampilkan diagram dari dbdiagram.io
> Gaya: santai, sederhana, kayak jelasin ke temen

---

## Pembukaan (30 detik)

> "Oke, sekarang saya mau jelasin bagian **database** dari sistem absensi karyawan yang kita buat."
>
> "Database kita pakai **MongoDB Atlas** — jadi cloud, ga perlu install apa-apa."
>
> "Totalnya ada **7 tabel**. Saya bagi jadi 3 kelompok biar gampang: **tabel inti**, **tabel pengajuan**, sama **tabel pendukung**."

---

## Kelompok 1: Tabel Inti — 4 Tabel (2-3 menit)

> "Ini 4 tabel paling penting yang jadi tulang punggung sistem."

---

### 1. Tabel `users` 👤

> "Pertama, **users**. Ini tabel buat **login**."
>
> "Isinya cuma: **email, password, sama role**."
>
> "Password-nya ga disimpan mentah ya — di-**hash pakai bcrypt**, jadi aman."
>
> "Role-nya cuma 2: **admin** atau **karyawan**."
>
> "Nah yang penting: **admin itu cuma bisa login doang**. Admin ga punya data karyawan, ga punya shift, ga bisa clock in. Admin tugasnya **ngelola sistem** — approve request, lihat laporan, posting pengumuman."
>
> "Kalau **karyawan**, dia punya akun login di sini, terus data lengkapnya ada di tabel berikutnya."

---

### 2. Tabel `employees` 👷

> "Tabel kedua, **employees**. Ini **profil lengkap karyawan**."
>
> "Isinya: nama, departemen, nomor telepon, dan yang penting — **shiftId**."
>
> "**shiftId** ini nyambung ke tabel shifts, buat nentuin jam kerja karyawan."
>
> "Jadi gini alurnya: karyawan **login pakai tabel users** → **data profil ada di employees** → **jadwal kerja diambil dari shifts**."
>
> "Relasinya **one-to-one**: 1 akun login = 1 profil karyawan."
>
> "Admin ga punya record di tabel ini ya, karena admin bukan karyawan."

---

### 3. Tabel `shifts` ⏰

> "Tabel ketiga, **shifts**. Ini **master data jadwal kerja**."
>
> "Default-nya kita sediakan 3: **Shift Pagi** jam 7 sampai 3 sore, **Shift Siang** jam 2 siang sampai jam 10 malam, **Shift Malam** jam 10 malam sampai jam 6 pagi."
>
> "Admin juga bisa **nambah shift custom** kalau mau."
>
> "Kenapa dipisah jadi tabel sendiri? Karena **1 shift bisa dipakai banyak karyawan**. Misal 10 orang sama-sama shift pagi, cukup bikin 1 record shift pagi aja."
>
> "Yang keren, **data shift ini juga dipake sistem buat ngitung telat dan lembur otomatis**. Nanti saya jelasin di tabel berikutnya."

---

### 4. Tabel `attendance` 📅

> "Tabel keempat dan **paling penting**: **attendance** — tabel absensi harian."
>
> "Intinya simpel: **siapa, tanggal berapa, jam masuk berapa, jam pulang berapa**."
>
> "Statusnya ada 3: **hadir**, **izin**, atau **sakit**. Ga ada cuti ya — soalnya izin sama cuti itu sama aja, jadi kita sederhanakan."
>
> *(Tunjuk field telatMenit dan lemburMenit)*
>
> "Nah ini yang keren — ada field **telatMenit** dan **lemburMenit** yang **dihitung otomatis** sama sistem."
>
> "Caranya gimana? Sistem bandingin jam masuk karyawan sama jam mulai shift-nya. Contoh: shift mulai jam 7, karyawan clock in jam 7 lewat 15 — otomatis **telatMenit jadi 15**."
>
> "Sama buat lembur: shift selesai jam 3 sore, karyawan clock out jam 4 sore — **lemburMenit otomatis 60**."
>
> "Jadi admin ga perlu hitung manual."
>
> "Oh iya, ada **constraint**: 1 karyawan cuma boleh punya **1 record per hari**. Ga bisa dobel."

---

## Kelompok 2: Tabel Pengajuan — 1 Tabel (1-2 menit)

> "Sekarang masuk ke tabel pengajuan."

---

### 5. Tabel `requests` 📝 *(BARU — hasil penggabungan)*

> "Nah ini yang menarik. Di awal kita punya 2 tabel terpisah: **shiftRequests** buat minta ganti shift, sama **leaveRequests** buat minta izin atau sakit."
>
> "Tapi ternyata **flow-nya sama persis**: karyawan ajukan → admin approve atau reject."
>
> "Jadi kita **gabungin jadi 1 tabel**: **requests**."
>
> "Bedanya lewat field **tipe**. Ada 3 tipe:"
>
> "**Pertama, izin** — kalau karyawan mau izin atau cuti. Izin sama cuti kita anggap sama ya."
>
> "**Kedua, sakit** — kalau karyawan sakit."
>
> "**Ketiga, ganti_shift** — kalau karyawan mau pindah shift. Misalnya dari shift pagi ke shift malam."
>
> "Kalau tipe-nya **izin** atau **sakit**, yang diisi itu **tanggal mulai, tanggal selesai, sama alasan**. Field shift-nya kosong."
>
> "Kalau tipe-nya **ganti_shift**, yang diisi itu **currentShiftId sama requestedShiftId** — shift sekarang apa, mau pindah ke shift apa."
>
> "Terus kalau admin **approve**:"
>
> "- Kalau izin/sakit → sistem **otomatis bikin attendance records** di tanggal-tanggal yang diminta, statusnya izin atau sakit. Jadi admin ga perlu input manual."
>
> "- Kalau ganti shift → sistem **otomatis update shift karyawan** ke yang baru."
>
> "Simpel kan? 2 tabel jadi 1, tapi fungsinya sama."

---

## Kelompok 3: Tabel Pendukung — 2 Tabel (1 menit)

---

### 6. Tabel `announcements` 📢

> "Tabel **announcements** buat **pengumuman**. Admin bisa posting pengumuman dengan judul, isi, dan level prioritas — **normal**, **penting**, atau **urgent**."
>
> "Pengumuman ini nanti muncul di dashboard karyawan."

---

### 7. Tabel `auditLogs` 🔒

> "Tabel terakhir, **auditLogs**. Ini penting buat **keamanan**."
>
> "Semua aktivitas di sistem itu **dicatat di sini**. Login, clock in, clock out, approve request, hapus karyawan — semua ke-record."
>
> "Yang bisa lihat log ini **cuma admin**. Karyawan ga bisa akses."
>
> "Buat jaga performa, log dibatasi **maksimal 500 record** — yang paling lama otomatis dihapus."
>
> "Jadi kalau ada apa-apa, admin bisa lacak: **siapa, ngapain, kapan**."

---

## Relasi Antar Tabel (30 detik)

> *(Tunjuk garis-garis relasi di diagram)*
>
> "Kalau kita lihat garisnya:"
>
> "**Users ke employees** — one-to-one. 1 akun = 1 profil karyawan."
>
> "**Shifts ke employees** — one-to-many. 1 shift bisa dipake banyak karyawan."
>
> "**Employees ke attendance** — one-to-many. 1 karyawan banyak record absensi."
>
> "**Employees ke requests** — one-to-many. 1 karyawan bisa banyak pengajuan."
>
> "**Shifts ke requests** — ada 2 relasi buat ganti shift: currentShiftId sama requestedShiftId."
>
> "**Users ke auditLogs** — one-to-many. 1 user banyak log."
>
> "**Announcements** berdiri sendiri, ga ada foreign key."

---

## Penutup (20 detik)

> "Jadi total **7 tabel** — turun dari rencana awal 8 tabel karena kita gabungin tabel request."
>
> "4 tabel inti, 1 tabel pengajuan, 2 tabel pendukung."
>
> "Yang mau ditekankan: sistem ini punya banyak fitur **otomatis** — hitung telat, hitung lembur, bikin attendance record otomatis pas izin di-approve, update shift otomatis."
>
> "Ada pertanyaan?"

---

## ⏱️ Estimasi Durasi

| Bagian | Durasi |
|--------|--------|
| Pembukaan | ~30 detik |
| Tabel Inti (4 tabel) | ~2-3 menit |
| Tabel Pengajuan (1 tabel) | ~1-2 menit |
| Tabel Pendukung (2 tabel) | ~1 menit |
| Relasi + Penutup | ~1 menit |
| **Total** | **~5-7 menit** |

---

## 💡 Tips Presentasi

1. **Tunjuk tabel yang lagi dibahas** di diagram — hover mouse ke tabel tersebut
2. **Highlight garis relasi** pas jelasin hubungan antar tabel
3. Kalau ditanya **"kenapa users sama employees dipisah?"** → *"Karena admin juga punya akun login tapi bukan karyawan. Kalau digabung, datanya rancu."*
4. Kalau ditanya **"kenapa izin sama cuti digabung?"** → *"Karena flow-nya sama — sama-sama ga masuk kerja. Biar simpel."*
5. Kalau ditanya **"kenapa request digabung jadi 1 tabel?"** → *"Karena proses-nya identik: karyawan ajukan, admin approve/reject. Cuma beda tipe doang."*
6. Tekankan fitur **otomatis**: hitung telat, hitung lembur, auto-generate attendance saat diapprove
