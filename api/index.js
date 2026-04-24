const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { readDB, writeDB } = require('../lib/mongodb');

const app = express();
const JWT_SECRET = process.env.JWT_SECRET || 'absen-karyawan-secret-key-2026';

// Middleware
app.use(cors());
app.use(express.json());

// ============ UTILITY FUNCTIONS ============
function generateId(prefix) {
  return prefix + Date.now().toString(36).toUpperCase() + Math.random().toString(36).substr(2, 4).toUpperCase();
}

function calculateLateMinutes(jamMasuk, shiftJamMulai) {
  if (!jamMasuk || !shiftJamMulai || jamMasuk === '-') return 0;
  const [h1, m1] = jamMasuk.split(':').map(Number);
  const [h2, m2] = shiftJamMulai.split(':').map(Number);
  const diff = (h1 * 60 + m1) - (h2 * 60 + m2);
  return diff > 0 ? diff : 0;
}

function calculateOvertimeMinutes(jamPulang, shiftJamSelesai) {
  if (!jamPulang || !shiftJamSelesai || jamPulang === '-') return 0;
  const [h1, m1] = jamPulang.split(':').map(Number);
  const [h2, m2] = shiftJamSelesai.split(':').map(Number);
  let pulangMin = h1 * 60 + m1;
  let selesaiMin = h2 * 60 + m2;
  if (selesaiMin < 360) selesaiMin += 1440;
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

function addAuditLog(db, userId, userName, action, detail) {
  db.auditLogs.push({ id: generateId('LOG'), userId, userName, action, detail, timestamp: new Date().toISOString() });
  if (db.auditLogs.length > 500) db.auditLogs = db.auditLogs.slice(-500);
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
    if (db.users.find(u => u.email === email)) return res.status(400).json({ error: 'Email sudah terdaftar' });
    const hashedPassword = await bcrypt.hash(password, 10);
    const userId = generateId('USR');
    const employeeId = generateId('EMP');
    db.users.push({ id: userId, nama, email, password: hashedPassword, role: 'karyawan', createdAt: new Date().toISOString() });
    db.employees.push({ id: employeeId, userId, nama, departemen: departemen || 'Umum', email, noTelpon: noTelpon || '-', shiftId: shiftId || 'SHF001', tanggalDaftar: new Date().toISOString(), status: 'aktif' });
    addAuditLog(db, userId, nama, 'REGISTER', `Karyawan baru: ${nama}`);
    await writeDB(db);
    res.json({ message: 'Registrasi berhasil', userId });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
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
    addAuditLog(db, user.id, user.nama, 'LOGIN', `${user.nama} login`);
    await writeDB(db);
    res.json({ message: 'Login berhasil', token, user: { id: user.id, nama: user.nama, email: user.email, role: user.role }, employee: employee || null });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ EMPLOYEE ROUTES ============
app.get('/api/employees', authMiddleware, async (req, res) => {
  try {
    const db = await readDB();
    const today = new Date().toISOString().split('T')[0];
    const employees = db.employees.map(emp => {
      const shift = db.shifts.find(s => s.id === emp.shiftId);
      const todayAttendance = db.attendance.find(a => a.employeeId === emp.id && a.tanggal === today);
      let enriched = null;
      if (todayAttendance && shift) {
        enriched = { ...todayAttendance, telatMenit: calculateLateMinutes(todayAttendance.jamMasuk, shift.jamMulai), lemburMenit: calculateOvertimeMinutes(todayAttendance.jamPulang, shift.jamSelesai), durasiKerja: calculateWorkDuration(todayAttendance.jamMasuk, todayAttendance.jamPulang) };
      } else if (todayAttendance) { enriched = todayAttendance; }
      return { ...emp, shift, todayAttendance: enriched };
    });
    res.json(employees);
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.post('/api/employees', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { nama, email, password, departemen, noTelpon, shiftId } = req.body;
    const db = await readDB();
    if (db.users.find(u => u.email === email)) return res.status(400).json({ error: 'Email sudah terdaftar' });
    const hashedPassword = await bcrypt.hash(password || 'karyawan123', 10);
    const userId = generateId('USR');
    const employeeId = generateId('EMP');
    db.users.push({ id: userId, nama, email, password: hashedPassword, role: 'karyawan', createdAt: new Date().toISOString() });
    db.employees.push({ id: employeeId, userId, nama, departemen: departemen || 'Umum', email, noTelpon: noTelpon || '-', shiftId: shiftId || 'SHF001', tanggalDaftar: new Date().toISOString(), status: 'aktif' });
    addAuditLog(db, req.user.id, req.user.nama, 'ADD_EMPLOYEE', `Tambah karyawan: ${nama}`);
    await writeDB(db);
    res.json({ message: 'Karyawan berhasil ditambahkan', employeeId });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.put('/api/employees/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const idx = db.employees.findIndex(e => e.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
    const { nama, departemen, noTelpon, shiftId, status } = req.body;
    if (nama) { db.employees[idx].nama = nama; const userIdx = db.users.findIndex(u => u.id === db.employees[idx].userId); if (userIdx !== -1) db.users[userIdx].nama = nama; }
    if (departemen) db.employees[idx].departemen = departemen;
    if (noTelpon) db.employees[idx].noTelpon = noTelpon;
    if (shiftId) db.employees[idx].shiftId = shiftId;
    if (status) db.employees[idx].status = status;
    addAuditLog(db, req.user.id, req.user.nama, 'EDIT_EMPLOYEE', `Edit karyawan: ${db.employees[idx].nama}`);
    await writeDB(db);
    res.json({ message: 'Data karyawan diperbarui' });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.delete('/api/employees/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const emp = db.employees.find(e => e.id === req.params.id);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
    db.employees = db.employees.filter(e => e.id !== req.params.id);
    db.users = db.users.filter(u => u.id !== emp.userId);
    db.attendance = db.attendance.filter(a => a.employeeId !== req.params.id);
    addAuditLog(db, req.user.id, req.user.nama, 'DELETE_EMPLOYEE', `Hapus karyawan: ${emp.nama}`);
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
    records = records.map(a => {
      const emp = db.employees.find(e => e.id === a.employeeId);
      const shift = emp ? db.shifts.find(s => s.id === emp.shiftId) : null;
      return { ...a, employee: emp || null, shift: shift || null, telatMenit: shift ? calculateLateMinutes(a.jamMasuk, shift.jamMulai) : (a.telatMenit || 0), lemburMenit: shift ? calculateOvertimeMinutes(a.jamPulang, shift.jamSelesai) : (a.lemburMenit || 0), durasiKerja: calculateWorkDuration(a.jamMasuk, a.jamPulang) };
    });
    res.json(records);
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.post('/api/attendance/clockin', authMiddleware, async (req, res) => {
  try {
    const db = await readDB();
    const employee = db.employees.find(e => e.userId === req.user.id);
    if (!employee) return res.status(404).json({ error: 'Data karyawan tidak ditemukan' });
    const today = new Date().toISOString().split('T')[0];
    if (db.attendance.find(a => a.employeeId === employee.id && a.tanggal === today)) return res.status(400).json({ error: 'Anda sudah clock in hari ini' });
    const jamMasuk = new Date().toTimeString().split(' ')[0].substring(0, 5);
    const shift = db.shifts.find(s => s.id === employee.shiftId);
    const telatMenit = shift ? calculateLateMinutes(jamMasuk, shift.jamMulai) : 0;
    const attendanceId = generateId('ATT');
    db.attendance.push({ id: attendanceId, employeeId: employee.id, tanggal: today, jamMasuk, jamPulang: null, status: 'hadir', telatMenit, lemburMenit: 0, keterangan: telatMenit > 0 ? `Terlambat ${telatMenit} menit` : '', createdAt: new Date().toISOString() });
    addAuditLog(db, req.user.id, req.user.nama, 'CLOCK_IN', `${req.user.nama} clock in jam ${jamMasuk}`);
    await writeDB(db);
    res.json({ message: 'Clock In berhasil', jamMasuk, attendanceId, telatMenit });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.post('/api/attendance/clockout', authMiddleware, async (req, res) => {
  try {
    const db = await readDB();
    const employee = db.employees.find(e => e.userId === req.user.id);
    if (!employee) return res.status(404).json({ error: 'Data karyawan tidak ditemukan' });
    const today = new Date().toISOString().split('T')[0];
    const idx = db.attendance.findIndex(a => a.employeeId === employee.id && a.tanggal === today);
    if (idx === -1) return res.status(400).json({ error: 'Anda belum clock in hari ini' });
    if (db.attendance[idx].jamPulang) return res.status(400).json({ error: 'Anda sudah clock out hari ini' });
    const jamPulang = new Date().toTimeString().split(' ')[0].substring(0, 5);
    db.attendance[idx].jamPulang = jamPulang;
    const shift = db.shifts.find(s => s.id === employee.shiftId);
    const lemburMenit = shift ? calculateOvertimeMinutes(jamPulang, shift.jamSelesai) : 0;
    db.attendance[idx].lemburMenit = lemburMenit;
    if (lemburMenit > 0) db.attendance[idx].keterangan = (db.attendance[idx].keterangan || '') + (db.attendance[idx].keterangan ? ' | ' : '') + `Lembur ${lemburMenit} menit`;
    addAuditLog(db, req.user.id, req.user.nama, 'CLOCK_OUT', `${req.user.nama} clock out jam ${jamPulang}`);
    await writeDB(db);
    res.json({ message: 'Clock Out berhasil', jamPulang, lemburMenit });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.post('/api/attendance/status', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const { employeeId, tanggal, status, keterangan } = req.body;
    const today = tanggal || new Date().toISOString().split('T')[0];
    let idx = db.attendance.findIndex(a => a.employeeId === employeeId && a.tanggal === today);
    if (idx === -1) {
      db.attendance.push({ id: generateId('ATT'), employeeId, tanggal: today, jamMasuk: '-', jamPulang: '-', status, telatMenit: 0, lemburMenit: 0, keterangan: keterangan || '', createdAt: new Date().toISOString() });
    } else { db.attendance[idx].status = status; db.attendance[idx].keterangan = keterangan || db.attendance[idx].keterangan; }
    addAuditLog(db, req.user.id, req.user.nama, 'SET_STATUS', `Set status ${status} untuk ${employeeId}`);
    await writeDB(db);
    res.json({ message: 'Status absensi diperbarui' });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ DASHBOARD STATS ============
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
    const weeklyTrend = [];
    for (let i = 6; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); const ds = d.toISOString().split('T')[0]; const da = db.attendance.filter(a => a.tanggal === ds); weeklyTrend.push({ tanggal: ds, hari: d.toLocaleDateString('id-ID', { weekday: 'short' }), hadir: da.filter(a => a.status === 'hadir').length, izin: da.filter(a => a.status === 'izin').length, sakit: da.filter(a => a.status === 'sakit').length, tidakHadir: totalKaryawan - da.length }); }
    const departments = {};
    db.employees.forEach(emp => { if (!departments[emp.departemen]) departments[emp.departemen] = { total: 0, hadir: 0 }; departments[emp.departemen].total++; if (todayAttendance.find(a => a.employeeId === emp.id && a.status === 'hadir')) departments[emp.departemen].hadir++; });
    const pendingRequests = (db.requests || []).filter(r => r.status === 'pending').length;
    res.json({ totalKaryawan, hadir, tidakHadir, izinSakit, telat, lembur, tanggal: today, weeklyTrend, departments, pendingLeave: pendingRequests, pendingShift: 0 });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ SHIFT ROUTES ============
app.get('/api/shifts', authMiddleware, async (req, res) => {
  try { res.json((await readDB()).shifts); }
  catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.post('/api/shifts', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const { nama, jamMulai, jamSelesai, warna } = req.body;
    const shiftId = generateId('SHF');
    db.shifts.push({ id: shiftId, nama, jamMulai, jamSelesai, warna: warna || '#3B82F6' });
    addAuditLog(db, req.user.id, req.user.nama, 'ADD_SHIFT', `Tambah shift: ${nama}`);
    await writeDB(db);
    res.json({ message: 'Shift ditambahkan', shiftId });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ UNIFIED REQUEST ROUTES ============
app.post('/api/requests', authMiddleware, async (req, res) => {
  try {
    const db = await readDB();
    const employee = db.employees.find(e => e.userId === req.user.id);
    if (!employee) return res.status(404).json({ error: 'Data karyawan tidak ditemukan' });
    const { tipe, tanggalMulai, tanggalSelesai, alasan, requestedShiftId } = req.body;
    if (!['izin', 'sakit', 'ganti_shift'].includes(tipe)) return res.status(400).json({ error: 'Tipe request tidak valid' });
    if (tipe === 'ganti_shift') {
      if (!requestedShiftId) return res.status(400).json({ error: 'requestedShiftId harus diisi' });
      if (!db.shifts.find(s => s.id === requestedShiftId)) return res.status(404).json({ error: 'Shift tidak ditemukan' });
      if (employee.shiftId === requestedShiftId) return res.status(400).json({ error: 'Anda sudah menggunakan shift ini' });
      const requestId = generateId('REQ');
      db.requests.push({ id: requestId, employeeId: employee.id, tipe: 'ganti_shift', tanggalMulai: tanggalMulai || new Date().toISOString().split('T')[0], tanggalSelesai: tanggalSelesai || new Date().toISOString().split('T')[0], jumlahHari: 1, alasan: alasan || '', currentShiftId: employee.shiftId, requestedShiftId, status: 'pending', createdAt: new Date().toISOString() });
      addAuditLog(db, req.user.id, req.user.nama, 'REQUEST_SUBMIT', `${req.user.nama} mengajukan pergantian shift`);
      await writeDB(db);
      res.json({ message: 'Request pergantian shift berhasil dikirim', requestId });
    } else {
      if (!tanggalMulai || !tanggalSelesai) return res.status(400).json({ error: 'Tanggal mulai dan selesai harus diisi' });
      const jumlahHari = Math.ceil(Math.abs(new Date(tanggalSelesai) - new Date(tanggalMulai)) / (1000 * 60 * 60 * 24)) + 1;
      const requestId = generateId('REQ');
      db.requests.push({ id: requestId, employeeId: employee.id, tipe, tanggalMulai, tanggalSelesai, jumlahHari, alasan: alasan || '', currentShiftId: null, requestedShiftId: null, status: 'pending', createdAt: new Date().toISOString() });
      addAuditLog(db, req.user.id, req.user.nama, 'REQUEST_SUBMIT', `${req.user.nama} mengajukan ${tipe} (${tanggalMulai} s/d ${tanggalSelesai})`);
      await writeDB(db);
      res.json({ message: 'Pengajuan berhasil dikirim', requestId });
    }
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.get('/api/requests', authMiddleware, async (req, res) => {
  try {
    const db = await readDB();
    const { tipe } = req.query;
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

app.put('/api/requests/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const idx = (db.requests || []).findIndex(r => r.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Request tidak ditemukan' });
    const { status } = req.body;
    if (!['approved', 'rejected'].includes(status)) return res.status(400).json({ error: 'Status harus approved atau rejected' });
    db.requests[idx].status = status;
    if (status === 'approved') {
      const request = db.requests[idx];
      if (request.tipe === 'ganti_shift') {
        const empIdx = db.employees.findIndex(e => e.id === request.employeeId);
        if (empIdx !== -1) db.employees[empIdx].shiftId = request.requestedShiftId;
      } else {
        for (let d = new Date(request.tanggalMulai); d <= new Date(request.tanggalSelesai); d.setDate(d.getDate() + 1)) {
          const ds = d.toISOString().split('T')[0];
          const ei = db.attendance.findIndex(a => a.employeeId === request.employeeId && a.tanggal === ds);
          if (ei === -1) { db.attendance.push({ id: generateId('ATT'), employeeId: request.employeeId, tanggal: ds, jamMasuk: '-', jamPulang: '-', status: request.tipe, telatMenit: 0, lemburMenit: 0, keterangan: `${request.tipe.charAt(0).toUpperCase() + request.tipe.slice(1)}: ${request.alasan || '-'}`, createdAt: new Date().toISOString() }); }
          else { db.attendance[ei].status = request.tipe; db.attendance[ei].keterangan = `${request.tipe.charAt(0).toUpperCase() + request.tipe.slice(1)}: ${request.alasan || '-'}`; }
        }
      }
    }
    const emp = db.employees.find(e => e.id === db.requests[idx].employeeId);
    addAuditLog(db, req.user.id, req.user.nama, status === 'approved' ? 'REQUEST_APPROVED' : 'REQUEST_REJECTED', `Admin ${status} request ${db.requests[idx].tipe} dari ${emp?.nama || 'unknown'}`);
    await writeDB(db);
    res.json({ message: `Request ${status}` });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ ANNOUNCEMENT ROUTES ============
app.get('/api/announcements', authMiddleware, async (req, res) => {
  try { const db = await readDB(); res.json([...db.announcements].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))); }
  catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.post('/api/announcements', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const { judul, isi, prioritas } = req.body;
    if (!judul || !isi) return res.status(400).json({ error: 'Judul dan isi harus diisi' });
    const id = generateId('ANN');
    db.announcements.push({ id, judul, isi, prioritas: prioritas || 'normal', author: req.user.nama, createdAt: new Date().toISOString() });
    addAuditLog(db, req.user.id, req.user.nama, 'ADD_ANNOUNCEMENT', `Posting: ${judul}`);
    await writeDB(db);
    res.json({ message: 'Pengumuman diposting', announcementId: id });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.delete('/api/announcements/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    db.announcements = db.announcements.filter(a => a.id !== req.params.id);
    addAuditLog(db, req.user.id, req.user.nama, 'DELETE_ANNOUNCEMENT', 'Hapus pengumuman');
    await writeDB(db);
    res.json({ message: 'Pengumuman dihapus' });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ AUDIT LOG ============
app.get('/api/audit-logs', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    let logs = [...db.auditLogs].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    if (req.query.limit) logs = logs.slice(0, parseInt(req.query.limit));
    res.json(logs);
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ EXPORT CSV ============
app.get('/api/export/attendance', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const { startDate, endDate, departemen } = req.query;
    let records = db.attendance;
    if (startDate && endDate) records = records.filter(a => a.tanggal >= startDate && a.tanggal <= endDate);
    records = records.map(a => { const emp = db.employees.find(e => e.id === a.employeeId); const shift = emp ? db.shifts.find(s => s.id === emp.shiftId) : null; return { ...a, employee: emp, shift }; });
    if (departemen) records = records.filter(a => a.employee?.departemen === departemen);
    records.sort((a, b) => a.tanggal.localeCompare(b.tanggal));
    const csv = '\uFEFF' + 'Tanggal,Nama,Email,Departemen,Shift,Jam Masuk,Jam Pulang,Status,Telat (menit),Lembur (menit),Durasi,Keterangan\n' + records.map(a => [a.tanggal, a.employee?.nama || '-', a.employee?.email || '-', a.employee?.departemen || '-', a.shift?.nama || '-', a.jamMasuk || '-', a.jamPulang || '-', a.status || '-', a.telatMenit || 0, a.lemburMenit || 0, calculateWorkDuration(a.jamMasuk, a.jamPulang), (a.keterangan || '-').replace(/,/g, ';')].join(',')).join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=laporan-${startDate || 'all'}.csv`);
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
    res.json({ id: user.id, nama: user.nama, email: user.email, role: user.role, employee, shift });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.put('/api/me/password', authMiddleware, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Password lama dan baru harus diisi' });
    if (newPassword.length < 6) return res.status(400).json({ error: 'Password baru minimal 6 karakter' });
    const db = await readDB();
    const user = db.users.find(u => u.id === req.user.id);
    if (!user) return res.status(404).json({ error: 'User tidak ditemukan' });
    const valid = await bcrypt.compare(currentPassword, user.password);
    if (!valid) return res.status(400).json({ error: 'Password lama salah' });
    user.password = await bcrypt.hash(newPassword, 10);
    addAuditLog(db, req.user.id, req.user.nama, 'CHANGE_PASSWORD', 'Ubah password');
    await writeDB(db);
    res.json({ message: 'Password berhasil diubah' });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.put('/api/me/profile', authMiddleware, async (req, res) => {
  try {
    const { nama, noTelpon } = req.body;
    const db = await readDB();
    const user = db.users.find(u => u.id === req.user.id);
    if (!user) return res.status(404).json({ error: 'User tidak ditemukan' });
    if (nama) user.nama = nama;
    const employee = db.employees.find(e => e.userId === req.user.id);
    if (employee) { if (nama) employee.nama = nama; if (noTelpon) employee.noTelpon = noTelpon; }
    await writeDB(db);
    res.json({ message: 'Profil berhasil diperbarui' });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.put('/api/admin/employees/:id/reset-password', authMiddleware, adminOnly, async (req, res) => {
  try {
    const db = await readDB();
    const emp = db.employees.find(e => e.id === req.params.id);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
    const user = db.users.find(u => u.id === emp.userId);
    if (!user) return res.status(404).json({ error: 'User tidak ditemukan' });
    user.password = await bcrypt.hash(req.body.newPassword || 'karyawan123', 10);
    addAuditLog(db, req.user.id, req.user.nama, 'RESET_PASSWORD', `Reset password: ${emp.nama}`);
    await writeDB(db);
    res.json({ message: 'Password karyawan berhasil di-reset' });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

app.post('/api/admin/reset-database', authMiddleware, adminOnly, async (req, res) => {
  try {
    const hp = await bcrypt.hash('admin123', 10);
    await writeDB({ users: [{ id: 'USRADMIN001', nama: 'Administrator', email: 'admin@company.com', password: hp, role: 'admin', createdAt: new Date().toISOString() }], employees: [], attendance: [], shifts: [{ id: 'SHF001', nama: 'Shift Pagi', jamMulai: '07:00', jamSelesai: '15:00', warna: '#F59E0B' }, { id: 'SHF002', nama: 'Shift Siang', jamMulai: '14:00', jamSelesai: '22:00', warna: '#3B82F6' }, { id: 'SHF003', nama: 'Shift Malam', jamMulai: '22:00', jamSelesai: '06:00', warna: '#8B5CF6' }], requests: [], announcements: [], auditLogs: [{ id: 'LOG_INIT', userId: 'USRADMIN001', userName: 'Administrator', action: 'RESET_DB', detail: 'Database di-reset', timestamp: new Date().toISOString() }] });
    res.json({ message: 'Database berhasil di-reset' });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// Display endpoints
app.get('/api/display/employees', async (req, res) => {
  try {
    const db = await readDB();
    const today = new Date().toISOString().split('T')[0];
    const employees = db.employees.filter(e => e.status === 'aktif').map(emp => ({ id: emp.id, userId: emp.userId, nama: emp.nama, departemen: emp.departemen, shift: db.shifts.find(s => s.id === emp.shiftId), todayAttendance: db.attendance.find(a => a.employeeId === emp.id && a.tanggal === today) || null }));
    res.json({ employees, departemenList: [...new Set(employees.map(e => e.departemen))].sort() });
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
    if (!await bcrypt.compare(password, user.password)) return res.status(400).json({ error: 'Password salah' });
    const today = new Date().toISOString().split('T')[0];
    if (db.attendance.find(a => a.employeeId === emp.id && a.tanggal === today)) return res.status(400).json({ error: 'Sudah clock in hari ini' });
    const jamMasuk = new Date().toTimeString().split(' ')[0].substring(0, 5);
    const shift = db.shifts.find(s => s.id === emp.shiftId);
    const telatMenit = shift ? calculateLateMinutes(jamMasuk, shift.jamMulai) : 0;
    db.attendance.push({ id: generateId('ATT'), employeeId: emp.id, tanggal: today, jamMasuk, jamPulang: null, status: 'hadir', telatMenit, lemburMenit: 0, keterangan: (telatMenit > 0 ? `Terlambat ${telatMenit} menit | ` : '') + 'Via Display', createdAt: new Date().toISOString() });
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
    if (!await bcrypt.compare(password, user.password)) return res.status(400).json({ error: 'Password salah' });
    const today = new Date().toISOString().split('T')[0];
    const idx = db.attendance.findIndex(a => a.employeeId === emp.id && a.tanggal === today);
    if (idx === -1) return res.status(400).json({ error: 'Belum clock in hari ini' });
    if (db.attendance[idx].jamPulang) return res.status(400).json({ error: 'Sudah clock out hari ini' });
    const jamPulang = new Date().toTimeString().split(' ')[0].substring(0, 5);
    db.attendance[idx].jamPulang = jamPulang;
    const shift = db.shifts.find(s => s.id === emp.shiftId);
    const lemburMenit = shift ? calculateOvertimeMinutes(jamPulang, shift.jamSelesai) : 0;
    db.attendance[idx].lemburMenit = lemburMenit;
    if (lemburMenit > 0) db.attendance[idx].keterangan = (db.attendance[idx].keterangan || '') + ` | Lembur ${lemburMenit} menit`;
    addAuditLog(db, emp.userId, emp.nama, 'CLOCK_OUT_DISPLAY', `${emp.nama} clock out via display jam ${jamPulang}`);
    await writeDB(db);
    res.json({ message: 'Clock Out berhasil!', jamPulang, nama: emp.nama, lemburMenit });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

module.exports = app;
