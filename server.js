require('dotenv').config();
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'absen-karyawan-secret-key-2026';

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ============ DATABASE - USE MONGODB ============
const { readDB, writeDB } = require('./lib/mongodb');

function generateId(prefix) {
  return prefix + Date.now().toString(36).toUpperCase() + Math.random().toString(36).substr(2, 4).toUpperCase();
}

// ============ UTILITY: LATE & OVERTIME DETECTION ============
function calculateLateMinutes(jamMasuk, shiftJamMulai) {
  if (!jamMasuk || !shiftJamMulai || jamMasuk === '-') return 0;
  const [h1, m1] = jamMasuk.split(':').map(Number);
  const [h2, m2] = shiftJamMulai.split(':').map(Number);
  const masukMin = h1 * 60 + m1;
  const mulaiMin = h2 * 60 + m2;
  const diff = masukMin - mulaiMin;
  return diff > 0 ? diff : 0;
}

function calculateOvertimeMinutes(jamPulang, shiftJamSelesai) {
  if (!jamPulang || !shiftJamSelesai || jamPulang === '-') return 0;
  const [h1, m1] = jamPulang.split(':').map(Number);
  const [h2, m2] = shiftJamSelesai.split(':').map(Number);
  let pulangMin = h1 * 60 + m1;
  let selesaiMin = h2 * 60 + m2;
  // Handle night shift (selesai crosses midnight)
  if (selesaiMin < 360) selesaiMin += 1440; // before 6 AM = next day
  if (pulangMin < 360 && h1 < 12) pulangMin += 1440;
  const diff = pulangMin - selesaiMin;
  return diff > 0 ? diff : 0;
}

function calculateWorkDuration(jamMasuk, jamPulang) {
  if (!jamMasuk || !jamPulang || jamMasuk === '-' || jamPulang === '-') return 0;
  const [h1, m1] = jamMasuk.split(':').map(Number);
  const [h2, m2] = jamPulang.split(':').map(Number);
  let mins = (h2 * 60 + m2) - (h1 * 60 + m1);
  if (mins < 0) mins += 24 * 60;
  return mins;
}

// ============ AUDIT LOG HELPER ============
function addAuditLog(db, userId, userName, action, detail) {
  db.auditLogs.push({
    id: generateId('LOG'),
    userId,
    userName,
    action,
    detail,
    timestamp: new Date().toISOString()
  });
  // Keep only last 500 logs
  if (db.auditLogs.length > 500) {
    db.auditLogs = db.auditLogs.slice(-500);
  }
}

// ============ AUTH MIDDLEWARE ============
function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Token tidak ditemukan' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Token tidak valid' });
  }
}

function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Akses ditolak' });
  next();
}

// ============ AUTH ROUTES ============
app.post('/api/auth/register', async (req, res) => {
  try {
    const { nama, email, password, departemen, noTelpon, shiftId } = req.body;
    const db = await readDB();

    if (db.users.find(u => u.email === email)) {
      return res.status(400).json({ error: 'Email sudah terdaftar' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const userId = generateId('USR');
    const employeeId = generateId('EMP');

    db.users.push({
      id: userId,
      nama,
      email,
      password: hashedPassword,
      role: 'karyawan',
      createdAt: new Date().toISOString()
    });

    db.employees.push({
      id: employeeId,
      userId,
      nama,
      departemen: departemen || 'Umum',
      email,
      noTelpon: noTelpon || '-',
      shiftId: shiftId || 'SHF001',
      tanggalDaftar: new Date().toISOString(),
      status: 'aktif'
    });

    addAuditLog(db, userId, nama, 'REGISTER', `Karyawan baru mendaftar: ${nama} (${email})`);
    await writeDB(db);
    res.json({ message: 'Registrasi berhasil', userId });
  } catch (err) {
    res.status(500).json({ error: 'Server error: ' + err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const db = await readDB();
    const user = db.users.find(u => u.email === email);

    if (!user) return res.status(400).json({ error: 'Email tidak ditemukan' });

    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) return res.status(400).json({ error: 'Password salah' });

    const token = jwt.sign({ id: user.id, email: user.email, role: user.role, nama: user.nama }, JWT_SECRET, { expiresIn: '24h' });

    const employee = db.employees.find(e => e.userId === user.id);

    addAuditLog(db, user.id, user.nama, 'LOGIN', `${user.nama} login ke sistem`);
    await writeDB(db);

    res.json({
      message: 'Login berhasil',
      token,
      user: { id: user.id, nama: user.nama, email: user.email, role: user.role },
      employee: employee || null
    });
  } catch (err) {
    res.status(500).json({ error: 'Server error: ' + err.message });
  }
});

// ============ EMPLOYEE ROUTES ============
app.get('/api/employees', authMiddleware, async (req, res) => {
  try {
    const db = await readDB();
    const today = new Date().toISOString().split('T')[0];

    const employees = db.employees.map(emp => {
      const shift = db.shifts.find(s => s.id === emp.shiftId);
      const todayAttendance = db.attendance.find(a => a.employeeId === emp.id && a.tanggal === today);

      // Enrich attendance with late/overtime info
      let enrichedAttendance = null;
      if (todayAttendance && shift) {
        const telatMenit = calculateLateMinutes(todayAttendance.jamMasuk, shift.jamMulai);
        const lemburMenit = calculateOvertimeMinutes(todayAttendance.jamPulang, shift.jamSelesai);
        const durasiKerja = calculateWorkDuration(todayAttendance.jamMasuk, todayAttendance.jamPulang);
        enrichedAttendance = { ...todayAttendance, telatMenit, lemburMenit, durasiKerja };
      } else if (todayAttendance) {
        enrichedAttendance = todayAttendance;
      }

      return { ...emp, shift, todayAttendance: enrichedAttendance };
    });

    res.json(employees);
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.post('/api/employees', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { nama, email, password, departemen, noTelpon, shiftId } = req.body;
    const db = await readDB();

    if (db.users.find(u => u.email === email)) {
      return res.status(400).json({ error: 'Email sudah terdaftar' });
    }

    const hashedPassword = await bcrypt.hash(password || 'karyawan123', 10);
    const userId = generateId('USR');
    const employeeId = generateId('EMP');

    db.users.push({
      id: userId,
      nama,
      email,
      password: hashedPassword,
      role: 'karyawan',
      createdAt: new Date().toISOString()
    });

    db.employees.push({
      id: employeeId,
      userId,
      nama,
      departemen: departemen || 'Umum',
      email,
      noTelpon: noTelpon || '-',
      shiftId: shiftId || 'SHF001',
      tanggalDaftar: new Date().toISOString(),
      status: 'aktif'
    });

    addAuditLog(db, req.user.id, req.user.nama, 'ADD_EMPLOYEE', `Admin menambahkan karyawan: ${nama} (${email})`);
    await writeDB(db);
    res.json({ message: 'Karyawan berhasil ditambahkan', employeeId });
  } catch (err) {
    res.status(500).json({ error: 'Server error: ' + err.message });
  }
});

app.put('/api/employees/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const idx = db.employees.findIndex(e => e.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });

    const { nama, departemen, noTelpon, shiftId, status } = req.body;
    if (nama) db.employees[idx].nama = nama;
    if (departemen) db.employees[idx].departemen = departemen;
    if (noTelpon) db.employees[idx].noTelpon = noTelpon;
    if (shiftId) db.employees[idx].shiftId = shiftId;
    if (status) db.employees[idx].status = status;

    // Update user nama juga
    if (nama) {
      const userIdx = db.users.findIndex(u => u.id === db.employees[idx].userId);
      if (userIdx !== -1) db.users[userIdx].nama = nama;
    }

    addAuditLog(db, req.user.id, req.user.nama, 'EDIT_EMPLOYEE', `Admin mengedit data karyawan: ${db.employees[idx].nama}`);
    await writeDB(db);
    res.json({ message: 'Data karyawan diperbarui' });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.delete('/api/employees/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const emp = db.employees.find(e => e.id === req.params.id);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });

    const empName = emp.nama;
    db.employees = db.employees.filter(e => e.id !== req.params.id);
    db.users = db.users.filter(u => u.id !== emp.userId);
    db.attendance = db.attendance.filter(a => a.employeeId !== req.params.id);

    addAuditLog(db, req.user.id, req.user.nama, 'DELETE_EMPLOYEE', `Admin menghapus karyawan: ${empName}`);
    await writeDB(db);
    res.json({ message: 'Karyawan dihapus' });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ ATTENDANCE ROUTES ============
app.get('/api/attendance', authMiddleware, async (req, res) => {
  try {
    const db = await readDB();
    const { employeeId, tanggal, startDate, endDate } = req.query;

    let records = db.attendance;

    if (employeeId) records = records.filter(a => a.employeeId === employeeId);
    if (tanggal) records = records.filter(a => a.tanggal === tanggal);
    if (startDate && endDate) records = records.filter(a => a.tanggal >= startDate && a.tanggal <= endDate);

    // Enrich with employee data + late/overtime
    records = records.map(a => {
      const emp = db.employees.find(e => e.id === a.employeeId);
      const shift = emp ? db.shifts.find(s => s.id === emp.shiftId) : null;
      const telatMenit = shift ? calculateLateMinutes(a.jamMasuk, shift.jamMulai) : 0;
      const lemburMenit = shift ? calculateOvertimeMinutes(a.jamPulang, shift.jamSelesai) : 0;
      const durasiKerja = calculateWorkDuration(a.jamMasuk, a.jamPulang);
      return { ...a, employee: emp || null, shift: shift || null, telatMenit, lemburMenit, durasiKerja };
    });

    res.json(records);
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// Clock In - with late detection
app.post('/api/attendance/clockin', authMiddleware, async (req, res) => {
  try {
    const db = await readDB();
    const employee = db.employees.find(e => e.userId === req.user.id);
    if (!employee) return res.status(404).json({ error: 'Data karyawan tidak ditemukan' });

    const today = new Date().toISOString().split('T')[0];
    const existing = db.attendance.find(a => a.employeeId === employee.id && a.tanggal === today);

    if (existing) return res.status(400).json({ error: 'Anda sudah clock in hari ini' });

    const now = new Date();
    const jamMasuk = now.toTimeString().split(' ')[0].substring(0, 5);

    // Calculate late
    const shift = db.shifts.find(s => s.id === employee.shiftId);
    const telatMenit = shift ? calculateLateMinutes(jamMasuk, shift.jamMulai) : 0;

    const attendanceId = generateId('ATT');
    db.attendance.push({
      id: attendanceId,
      employeeId: employee.id,
      tanggal: today,
      jamMasuk,
      jamPulang: null,
      status: 'hadir',
      telatMenit,
      lemburMenit: 0,
      keterangan: telatMenit > 0 ? `Terlambat ${telatMenit} menit` : '',
      createdAt: now.toISOString()
    });

    addAuditLog(db, req.user.id, req.user.nama, 'CLOCK_IN', `${req.user.nama} clock in jam ${jamMasuk}${telatMenit > 0 ? ` (telat ${telatMenit} menit)` : ''}`);
    await writeDB(db);
    res.json({ message: 'Clock In berhasil', jamMasuk, attendanceId, telatMenit });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// Clock Out - with overtime detection
app.post('/api/attendance/clockout', authMiddleware, async (req, res) => {
  try {
    const db = await readDB();
    const employee = db.employees.find(e => e.userId === req.user.id);
    if (!employee) return res.status(404).json({ error: 'Data karyawan tidak ditemukan' });

    const today = new Date().toISOString().split('T')[0];
    const idx = db.attendance.findIndex(a => a.employeeId === employee.id && a.tanggal === today);

    if (idx === -1) return res.status(400).json({ error: 'Anda belum clock in hari ini' });
    if (db.attendance[idx].jamPulang) return res.status(400).json({ error: 'Anda sudah clock out hari ini' });

    const now = new Date();
    const jamPulang = now.toTimeString().split(' ')[0].substring(0, 5);
    db.attendance[idx].jamPulang = jamPulang;

    // Calculate overtime
    const shift = db.shifts.find(s => s.id === employee.shiftId);
    const lemburMenit = shift ? calculateOvertimeMinutes(jamPulang, shift.jamSelesai) : 0;
    db.attendance[idx].lemburMenit = lemburMenit;

    // Update keterangan
    let ket = db.attendance[idx].keterangan || '';
    if (lemburMenit > 0) {
      ket += (ket ? ' | ' : '') + `Lembur ${lemburMenit} menit`;
    }
    db.attendance[idx].keterangan = ket;

    addAuditLog(db, req.user.id, req.user.nama, 'CLOCK_OUT', `${req.user.nama} clock out jam ${jamPulang}${lemburMenit > 0 ? ` (lembur ${lemburMenit} menit)` : ''}`);
    await writeDB(db);
    res.json({ message: 'Clock Out berhasil', jamPulang, lemburMenit });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// Admin: Set attendance status (izin, sakit, dll)
app.post('/api/attendance/status', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const { employeeId, tanggal, status, keterangan } = req.body;

    const today = tanggal || new Date().toISOString().split('T')[0];
    let idx = db.attendance.findIndex(a => a.employeeId === employeeId && a.tanggal === today);

    if (idx === -1) {
      const attendanceId = generateId('ATT');
      db.attendance.push({
        id: attendanceId,
        employeeId,
        tanggal: today,
        jamMasuk: '-',
        jamPulang: '-',
        status,
        telatMenit: 0,
        lemburMenit: 0,
        keterangan: keterangan || '',
        createdAt: new Date().toISOString()
      });
    } else {
      db.attendance[idx].status = status;
      db.attendance[idx].keterangan = keterangan || db.attendance[idx].keterangan;
    }

    const emp = db.employees.find(e => e.id === employeeId);
    addAuditLog(db, req.user.id, req.user.nama, 'SET_STATUS', `Admin set status ${status} untuk ${emp?.nama || employeeId} tanggal ${today}`);
    await writeDB(db);
    res.json({ message: 'Status absensi diperbarui' });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ DASHBOARD STATS (Enhanced) ============
app.get('/api/dashboard/stats', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const today = new Date().toISOString().split('T')[0];
    const todayAttendance = db.attendance.filter(a => a.tanggal === today);

    const totalKaryawan = db.employees.length;
    const hadir = todayAttendance.filter(a => a.status === 'hadir').length;
    const izinSakit = todayAttendance.filter(a => a.status === 'izin' || a.status === 'sakit').length;
    const tidakHadir = totalKaryawan - hadir - izinSakit;
    const telat = todayAttendance.filter(a => (a.telatMenit || 0) > 0).length;
    const lembur = todayAttendance.filter(a => (a.lemburMenit || 0) > 0).length;

    // Weekly trend (last 7 days)
    const weeklyTrend = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      const dayAtt = db.attendance.filter(a => a.tanggal === dateStr);
      weeklyTrend.push({
        tanggal: dateStr,
        hari: d.toLocaleDateString('id-ID', { weekday: 'short' }),
        hadir: dayAtt.filter(a => a.status === 'hadir').length,
        izin: dayAtt.filter(a => a.status === 'izin').length,
        sakit: dayAtt.filter(a => a.status === 'sakit').length,
        tidakHadir: totalKaryawan - dayAtt.length
      });
    }

    // Department breakdown
    const departments = {};
    db.employees.forEach(emp => {
      if (!departments[emp.departemen]) departments[emp.departemen] = { total: 0, hadir: 0 };
      departments[emp.departemen].total++;
      const att = todayAttendance.find(a => a.employeeId === emp.id && a.status === 'hadir');
      if (att) departments[emp.departemen].hadir++;
    });

    // Pending items
    const pendingRequests = (db.requests || []).filter(r => r.status === 'pending').length;

    res.json({
      totalKaryawan, hadir, tidakHadir, izinSakit, telat, lembur,
      tanggal: today,
      weeklyTrend,
      departments,
      pendingLeave: pendingRequests,
      pendingShift: 0
    });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ SHIFT ROUTES ============
app.get('/api/shifts', authMiddleware, async (req, res) => {
  try {
    const db = await readDB();
    res.json(db.shifts);
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.post('/api/shifts', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const { nama, jamMulai, jamSelesai, warna } = req.body;
    const shiftId = generateId('SHF');

    db.shifts.push({ id: shiftId, nama, jamMulai, jamSelesai, warna: warna || '#3B82F6' });
    addAuditLog(db, req.user.id, req.user.nama, 'ADD_SHIFT', `Admin menambahkan shift: ${nama} (${jamMulai}-${jamSelesai})`);
    await writeDB(db);
    res.json({ message: 'Shift ditambahkan', shiftId });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ UNIFIED REQUEST ROUTES ============
// POST /api/requests — karyawan submit request (izin/sakit/ganti_shift)
app.post('/api/requests', authMiddleware, async (req, res) => {
  try {
    const db = await readDB();
    const employee = db.employees.find(e => e.userId === req.user.id);
    if (!employee) return res.status(404).json({ error: 'Data karyawan tidak ditemukan' });

    const { tipe, tanggalMulai, tanggalSelesai, alasan, requestedShiftId } = req.body;

    // Validate tipe
    if (!['izin', 'sakit', 'ganti_shift'].includes(tipe)) {
      return res.status(400).json({ error: 'Tipe request tidak valid. Gunakan: izin, sakit, atau ganti_shift' });
    }

    if (tipe === 'ganti_shift') {
      // Shift change request
      if (!requestedShiftId) return res.status(400).json({ error: 'requestedShiftId harus diisi untuk ganti shift' });
      const targetShift = db.shifts.find(s => s.id === requestedShiftId);
      if (!targetShift) return res.status(404).json({ error: 'Shift yang diminta tidak ditemukan' });
      if (employee.shiftId === requestedShiftId) return res.status(400).json({ error: 'Anda sudah menggunakan shift ini' });

      const requestId = generateId('REQ');
      db.requests.push({
        id: requestId,
        employeeId: employee.id,
        tipe: 'ganti_shift',
        tanggalMulai: tanggalMulai || new Date().toISOString().split('T')[0],
        tanggalSelesai: tanggalSelesai || new Date().toISOString().split('T')[0],
        jumlahHari: 1,
        alasan: alasan || '',
        currentShiftId: employee.shiftId,
        requestedShiftId,
        status: 'pending',
        createdAt: new Date().toISOString()
      });

      addAuditLog(db, req.user.id, req.user.nama, 'REQUEST_SUBMIT', `${req.user.nama} mengajukan pergantian shift`);
      await writeDB(db);
      res.json({ message: 'Request pergantian shift berhasil dikirim', requestId });
    } else {
      // Leave request (izin / sakit)
      if (!tanggalMulai || !tanggalSelesai) {
        return res.status(400).json({ error: 'Tanggal mulai dan tanggal selesai harus diisi' });
      }

      const start = new Date(tanggalMulai);
      const end = new Date(tanggalSelesai);
      const diffTime = Math.abs(end - start);
      const jumlahHari = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;

      const requestId = generateId('REQ');
      db.requests.push({
        id: requestId,
        employeeId: employee.id,
        tipe, // izin or sakit
        tanggalMulai,
        tanggalSelesai,
        jumlahHari,
        alasan: alasan || '',
        currentShiftId: null,
        requestedShiftId: null,
        status: 'pending',
        createdAt: new Date().toISOString()
      });

      addAuditLog(db, req.user.id, req.user.nama, 'REQUEST_SUBMIT', `${req.user.nama} mengajukan ${tipe} (${tanggalMulai} s/d ${tanggalSelesai})`);
      await writeDB(db);
      res.json({ message: 'Pengajuan berhasil dikirim', requestId });
    }
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// GET /api/requests — get all requests (with employee + shift info)
app.get('/api/requests', authMiddleware, async (req, res) => {
  try {
    const db = await readDB();
    const { tipe } = req.query; // optional filter: izin, sakit, ganti_shift
    let requests = (db.requests || []).map(r => {
      const emp = db.employees.find(e => e.id === r.employeeId);
      const currentShift = r.currentShiftId ? db.shifts.find(s => s.id === r.currentShiftId) : null;
      const requestedShift = r.requestedShiftId ? db.shifts.find(s => s.id === r.requestedShiftId) : null;
      return { ...r, employee: emp || null, currentShift, requestedShift };
    });
    if (tipe) requests = requests.filter(r => r.tipe === tipe);
    requests.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json(requests);
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// PUT /api/requests/:id — admin approve/reject
app.put('/api/requests/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const idx = (db.requests || []).findIndex(r => r.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Request tidak ditemukan' });

    const { status } = req.body; // approved / rejected
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Status harus approved atau rejected' });
    }
    db.requests[idx].status = status;

    if (status === 'approved') {
      const request = db.requests[idx];

      if (request.tipe === 'ganti_shift') {
        // Update employee shift
        const empIdx = db.employees.findIndex(e => e.id === request.employeeId);
        if (empIdx !== -1) {
          db.employees[empIdx].shiftId = request.requestedShiftId;
        }
      } else {
        // izin / sakit — auto-create attendance records
        const start = new Date(request.tanggalMulai);
        const end = new Date(request.tanggalSelesai);

        for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
          const dateStr = d.toISOString().split('T')[0];
          const existing = db.attendance.findIndex(a => a.employeeId === request.employeeId && a.tanggal === dateStr);

          if (existing === -1) {
            db.attendance.push({
              id: generateId('ATT'),
              employeeId: request.employeeId,
              tanggal: dateStr,
              jamMasuk: '-',
              jamPulang: '-',
              status: request.tipe, // izin or sakit
              telatMenit: 0,
              lemburMenit: 0,
              keterangan: `${request.tipe.charAt(0).toUpperCase() + request.tipe.slice(1)}: ${request.alasan || '-'}`,
              createdAt: new Date().toISOString()
            });
          } else {
            db.attendance[existing].status = request.tipe;
            db.attendance[existing].keterangan = `${request.tipe.charAt(0).toUpperCase() + request.tipe.slice(1)}: ${request.alasan || '-'}`;
          }
        }
      }
    }

    const emp = db.employees.find(e => e.id === db.requests[idx].employeeId);
    const actionType = status === 'approved' ? 'REQUEST_APPROVED' : 'REQUEST_REJECTED';
    addAuditLog(db, req.user.id, req.user.nama, actionType, `Admin ${status} request ${db.requests[idx].tipe} dari ${emp?.nama || 'unknown'}`);
    await writeDB(db);
    res.json({ message: `Request ${status}` });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ ANNOUNCEMENT ROUTES ============
app.get('/api/announcements', authMiddleware, async (req, res) => {
  try {
    const db = await readDB();
    const announcements = [...db.announcements].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json(announcements);
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.post('/api/announcements', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const { judul, isi, prioritas } = req.body;
    if (!judul || !isi) return res.status(400).json({ error: 'Judul dan isi harus diisi' });

    const announcementId = generateId('ANN');
    db.announcements.push({
      id: announcementId,
      judul,
      isi,
      prioritas: prioritas || 'normal', // normal, penting, urgent
      author: req.user.nama,
      createdAt: new Date().toISOString()
    });

    addAuditLog(db, req.user.id, req.user.nama, 'ADD_ANNOUNCEMENT', `Admin memposting pengumuman: ${judul}`);
    await writeDB(db);
    res.json({ message: 'Pengumuman berhasil diposting', announcementId });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.delete('/api/announcements/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const ann = db.announcements.find(a => a.id === req.params.id);
    if (!ann) return res.status(404).json({ error: 'Pengumuman tidak ditemukan' });

    db.announcements = db.announcements.filter(a => a.id !== req.params.id);
    addAuditLog(db, req.user.id, req.user.nama, 'DELETE_ANNOUNCEMENT', `Admin menghapus pengumuman: ${ann.judul}`);
    await writeDB(db);
    res.json({ message: 'Pengumuman dihapus' });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ AUDIT LOG ROUTES ============
app.get('/api/audit-logs', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const { limit } = req.query;
    let logs = [...db.auditLogs].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    if (limit) logs = logs.slice(0, parseInt(limit));
    res.json(logs);
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ EXPORT ATTENDANCE (CSV) ============
app.get('/api/export/attendance', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const { startDate, endDate, departemen } = req.query;

    let records = db.attendance;
    if (startDate && endDate) {
      records = records.filter(a => a.tanggal >= startDate && a.tanggal <= endDate);
    }

    // Enrich
    records = records.map(a => {
      const emp = db.employees.find(e => e.id === a.employeeId);
      const shift = emp ? db.shifts.find(s => s.id === emp.shiftId) : null;
      return { ...a, employee: emp, shift };
    });

    if (departemen) {
      records = records.filter(a => a.employee?.departemen === departemen);
    }

    records.sort((a, b) => a.tanggal.localeCompare(b.tanggal));

    // Build CSV
    const headers = ['Tanggal', 'Nama', 'Email', 'Departemen', 'Shift', 'Jam Masuk', 'Jam Pulang', 'Status', 'Telat (menit)', 'Lembur (menit)', 'Durasi Kerja (menit)', 'Keterangan'];
    const rows = records.map(a => {
      const durasiKerja = calculateWorkDuration(a.jamMasuk, a.jamPulang);
      return [
        a.tanggal,
        a.employee?.nama || '-',
        a.employee?.email || '-',
        a.employee?.departemen || '-',
        a.shift?.nama || '-',
        a.jamMasuk || '-',
        a.jamPulang || '-',
        a.status || '-',
        a.telatMenit || 0,
        a.lemburMenit || 0,
        durasiKerja,
        (a.keterangan || '-').replace(/,/g, ';')
      ].join(',');
    });

    const csv = '\uFEFF' + headers.join(',') + '\n' + rows.join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=laporan-absensi-${startDate || 'all'}-${endDate || 'all'}.csv`);

    addAuditLog(db, req.user.id, req.user.nama, 'EXPORT_CSV', `Admin export laporan absensi (${startDate || 'all'} s/d ${endDate || 'all'})`);
    await writeDB(db);

    res.send(csv);
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ MY PROFILE ============
app.get('/api/me', authMiddleware, async (req, res) => {
  try {
    const db = await readDB();
    const user = db.users.find(u => u.id === req.user.id);
    const employee = db.employees.find(e => e.userId === req.user.id);
    const shift = employee ? db.shifts.find(s => s.id === employee.shiftId) : null;

    if (!user) return res.status(404).json({ error: 'User tidak ditemukan' });

    res.json({
      id: user.id,
      nama: user.nama,
      email: user.email,
      role: user.role,
      employee,
      shift
    });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ CHANGE PASSWORD ============
app.put('/api/me/password', authMiddleware, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Password lama dan baru harus diisi' });
    if (newPassword.length < 6) return res.status(400).json({ error: 'Password baru minimal 6 karakter' });

    const db = await readDB();
    const user = db.users.find(u => u.id === req.user.id);
    if (!user) return res.status(404).json({ error: 'User tidak ditemukan' });

    const validPassword = await bcrypt.compare(currentPassword, user.password);
    if (!validPassword) return res.status(400).json({ error: 'Password lama salah' });

    user.password = await bcrypt.hash(newPassword, 10);
    addAuditLog(db, req.user.id, req.user.nama, 'CHANGE_PASSWORD', `${req.user.nama} mengubah password`);
    await writeDB(db);
    res.json({ message: 'Password berhasil diubah' });
  } catch (err) {
    res.status(500).json({ error: 'Server error: ' + err.message });
  }
});

// ============ UPDATE PROFILE ============
app.put('/api/me/profile', authMiddleware, async (req, res) => {
  try {
    const { nama, noTelpon } = req.body;
    const db = await readDB();
    const user = db.users.find(u => u.id === req.user.id);
    if (!user) return res.status(404).json({ error: 'User tidak ditemukan' });

    if (nama) user.nama = nama;

    const employee = db.employees.find(e => e.userId === req.user.id);
    if (employee) {
      if (nama) employee.nama = nama;
      if (noTelpon) employee.noTelpon = noTelpon;
    }

    addAuditLog(db, req.user.id, req.user.nama, 'UPDATE_PROFILE', `${req.user.nama} memperbarui profil`);
    await writeDB(db);
    res.json({ message: 'Profil berhasil diperbarui' });
  } catch (err) {
    res.status(500).json({ error: 'Server error: ' + err.message });
  }
});

// ============ ADMIN: RESET PASSWORD KARYAWAN ============
app.put('/api/admin/employees/:id/reset-password', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { newPassword } = req.body;
    const db = await readDB();
    const emp = db.employees.find(e => e.id === req.params.id);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });

    const user = db.users.find(u => u.id === emp.userId);
    if (!user) return res.status(404).json({ error: 'User tidak ditemukan' });

    user.password = await bcrypt.hash(newPassword || 'karyawan123', 10);
    addAuditLog(db, req.user.id, req.user.nama, 'RESET_PASSWORD', `Admin mereset password karyawan: ${emp.nama}`);
    await writeDB(db);
    res.json({ message: `Password karyawan berhasil di-reset` });
  } catch (err) {
    res.status(500).json({ error: 'Server error: ' + err.message });
  }
});

// ============ ADMIN: RESET DATABASE ============
app.post('/api/admin/reset-database', authMiddleware, adminOnly, async (req, res) => {
  try {
    const hashedPassword = await bcrypt.hash('admin123', 10);
    const freshDB = {
      users: [
        {
          id: 'USRADMIN001',
          nama: 'Administrator',
          email: 'admin@company.com',
          password: hashedPassword,
          role: 'admin',
          createdAt: new Date().toISOString()
        }
      ],
      employees: [],
      attendance: [],
      shifts: [
        { id: 'SHF001', nama: 'Shift Pagi', jamMulai: '07:00', jamSelesai: '15:00', warna: '#F59E0B' },
        { id: 'SHF002', nama: 'Shift Siang', jamMulai: '14:00', jamSelesai: '22:00', warna: '#3B82F6' },
        { id: 'SHF003', nama: 'Shift Malam', jamMulai: '22:00', jamSelesai: '06:00', warna: '#8B5CF6' }
      ],
      requests: [],
      announcements: [],
      auditLogs: [{ id: 'LOG_INIT', userId: 'USRADMIN001', userName: 'Administrator', action: 'RESET_DB', detail: 'Database di-reset ke kondisi awal', timestamp: new Date().toISOString() }]
    };
    await writeDB(freshDB);
    res.json({ message: 'Database berhasil di-reset ke kondisi awal' });
  } catch (err) {
    res.status(500).json({ error: 'Server error: ' + err.message });
  }
});

// ============ DISPLAY KIOSK ENDPOINTS ============
app.get('/api/display/employees', async (req, res) => {
  try {
    const db = await readDB();
    const employees = db.employees.filter(e => e.status === 'aktif').map(emp => {
      const shift = db.shifts.find(s => s.id === emp.shiftId);
      const today = new Date().toISOString().split('T')[0];
      const todayAtt = db.attendance.find(a => a.employeeId === emp.id && a.tanggal === today);
      return { id: emp.id, userId: emp.userId, nama: emp.nama, departemen: emp.departemen, shift, todayAttendance: todayAtt || null };
    });
    const departemenList = [...new Set(employees.map(e => e.departemen))].sort();
    res.json({ employees, departemenList });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.post('/api/display/clockin', async (req, res) => {
  try {
    const { employeeId, password } = req.body;
    const db = await readDB();
    const emp = db.employees.find(e => e.id === employeeId);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
    const user = db.users.find(u => u.id === emp.userId);
    if (!user) return res.status(404).json({ error: 'User tidak ditemukan' });
    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.status(400).json({ error: 'Password salah' });
    const today = new Date().toISOString().split('T')[0];
    if (db.attendance.find(a => a.employeeId === emp.id && a.tanggal === today)) {
      return res.status(400).json({ error: 'Anda sudah clock in hari ini' });
    }
    const jamMasuk = new Date().toTimeString().split(' ')[0].substring(0, 5);
    const shift = db.shifts.find(s => s.id === emp.shiftId);
    const telatMenit = shift ? calculateLateMinutes(jamMasuk, shift.jamMulai) : 0;
    const attendanceId = generateId('ATT');
    db.attendance.push({
      id: attendanceId, employeeId: emp.id, tanggal: today, jamMasuk, jamPulang: null,
      status: 'hadir', telatMenit, lemburMenit: 0,
      keterangan: (telatMenit > 0 ? `Terlambat ${telatMenit} menit | ` : '') + 'Via Display Kantor',
      createdAt: new Date().toISOString()
    });
    addAuditLog(db, emp.userId, emp.nama, 'CLOCK_IN_DISPLAY', `${emp.nama} clock in via display jam ${jamMasuk}`);
    await writeDB(db);
    res.json({ message: 'Clock In berhasil!', jamMasuk, nama: emp.nama, telatMenit });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.post('/api/display/clockout', async (req, res) => {
  try {
    const { employeeId, password } = req.body;
    const db = await readDB();
    const emp = db.employees.find(e => e.id === employeeId);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
    const user = db.users.find(u => u.id === emp.userId);
    if (!user) return res.status(404).json({ error: 'User tidak ditemukan' });
    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.status(400).json({ error: 'Password salah' });
    const today = new Date().toISOString().split('T')[0];
    const idx = db.attendance.findIndex(a => a.employeeId === emp.id && a.tanggal === today);
    if (idx === -1) return res.status(400).json({ error: 'Anda belum clock in hari ini' });
    if (db.attendance[idx].jamPulang) return res.status(400).json({ error: 'Anda sudah clock out hari ini' });
    const jamPulang = new Date().toTimeString().split(' ')[0].substring(0, 5);
    db.attendance[idx].jamPulang = jamPulang;
    const shift = db.shifts.find(s => s.id === emp.shiftId);
    const lemburMenit = shift ? calculateOvertimeMinutes(jamPulang, shift.jamSelesai) : 0;
    db.attendance[idx].lemburMenit = lemburMenit;
    if (lemburMenit > 0) {
      db.attendance[idx].keterangan = (db.attendance[idx].keterangan || '') + ` | Lembur ${lemburMenit} menit`;
    }
    addAuditLog(db, emp.userId, emp.nama, 'CLOCK_OUT_DISPLAY', `${emp.nama} clock out via display jam ${jamPulang}`);
    await writeDB(db);
    res.json({ message: 'Clock Out berhasil!', jamPulang, nama: emp.nama, lemburMenit });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ SPA FALLBACK ============
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/register', (req, res) => res.sendFile(path.join(__dirname, 'public', 'register.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get('/karyawan', (req, res) => res.sendFile(path.join(__dirname, 'public', 'karyawan.html')));
app.get('/display', (req, res) => res.sendFile(path.join(__dirname, 'public', 'display.html')));

// ============ START SERVER ============
app.listen(PORT, () => {
  console.log(`Server berjalan di http://localhost:${PORT}`);
  console.log('Login Admin: admin@company.com / admin123');
  console.log('Database: MongoDB Atlas');
});
