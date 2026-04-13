const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');

const app = express();
const JWT_SECRET = 'absen-karyawan-secret-key-2026';

// Middleware
app.use(cors());
app.use(express.json());

// ============ DATABASE HELPERS ============
// Vercel serverless: /tmp is writable, copy database there on cold start
const DB_SOURCE = path.join(__dirname, '..', 'database.json');
const DB_PATH = path.join('/tmp', 'database.json');

function initDB() {
  if (!fs.existsSync(DB_PATH)) {
    // Copy from source on first cold start
    const sourceData = fs.readFileSync(DB_SOURCE, 'utf8');
    fs.writeFileSync(DB_PATH, sourceData, 'utf8');
  }
}

function readDB() {
  initDB();
  const data = fs.readFileSync(DB_PATH, 'utf8');
  return JSON.parse(data);
}

function writeDB(data) {
  initDB();
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf8');
}

function generateId(prefix) {
  return prefix + Date.now().toString(36).toUpperCase() + Math.random().toString(36).substr(2, 4).toUpperCase();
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
    const db = readDB();

    if (db.users.find(u => u.email === email)) {
      return res.status(400).json({ error: 'Email sudah terdaftar' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const userId = generateId('USR');
    const employeeId = generateId('EMP');

    db.users.push({
      id: userId, nama, email, password: hashedPassword, role: 'karyawan',
      createdAt: new Date().toISOString()
    });

    db.employees.push({
      id: employeeId, userId, nama, departemen: departemen || 'Umum', email,
      noTelpon: noTelpon || '-', shiftId: shiftId || 'SHF001',
      tanggalDaftar: new Date().toISOString(), status: 'aktif'
    });

    writeDB(db);
    res.json({ message: 'Registrasi berhasil', userId });
  } catch (err) {
    res.status(500).json({ error: 'Server error: ' + err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const db = readDB();
    const user = db.users.find(u => u.email === email);
    if (!user) return res.status(400).json({ error: 'Email tidak ditemukan' });

    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) return res.status(400).json({ error: 'Password salah' });

    const token = jwt.sign({ id: user.id, email: user.email, role: user.role, nama: user.nama }, JWT_SECRET, { expiresIn: '24h' });
    const employee = db.employees.find(e => e.userId === user.id);

    res.json({ message: 'Login berhasil', token, user: { id: user.id, nama: user.nama, email: user.email, role: user.role }, employee: employee || null });
  } catch (err) {
    res.status(500).json({ error: 'Server error: ' + err.message });
  }
});

// ============ EMPLOYEE ROUTES ============
app.get('/api/employees', authMiddleware, (req, res) => {
  const db = readDB();
  const today = new Date().toISOString().split('T')[0];
  const employees = db.employees.map(emp => {
    const shift = db.shifts.find(s => s.id === emp.shiftId);
    const todayAttendance = db.attendance.find(a => a.employeeId === emp.id && a.tanggal === today);
    return { ...emp, shift, todayAttendance };
  });
  res.json(employees);
});

app.post('/api/employees', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { nama, email, password, departemen, noTelpon, shiftId } = req.body;
    const db = readDB();
    if (db.users.find(u => u.email === email)) return res.status(400).json({ error: 'Email sudah terdaftar' });

    const hashedPassword = await bcrypt.hash(password || 'karyawan123', 10);
    const userId = generateId('USR');
    const employeeId = generateId('EMP');

    db.users.push({ id: userId, nama, email, password: hashedPassword, role: 'karyawan', createdAt: new Date().toISOString() });
    db.employees.push({ id: employeeId, userId, nama, departemen: departemen || 'Umum', email, noTelpon: noTelpon || '-', shiftId: shiftId || 'SHF001', tanggalDaftar: new Date().toISOString(), status: 'aktif' });

    writeDB(db);
    res.json({ message: 'Karyawan berhasil ditambahkan', employeeId });
  } catch (err) {
    res.status(500).json({ error: 'Server error: ' + err.message });
  }
});

app.put('/api/employees/:id', authMiddleware, adminOnly, (req, res) => {
  const db = readDB();
  const idx = db.employees.findIndex(e => e.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
  const { nama, departemen, noTelpon, shiftId, status } = req.body;
  if (nama) { db.employees[idx].nama = nama; const userIdx = db.users.findIndex(u => u.id === db.employees[idx].userId); if (userIdx !== -1) db.users[userIdx].nama = nama; }
  if (departemen) db.employees[idx].departemen = departemen;
  if (noTelpon) db.employees[idx].noTelpon = noTelpon;
  if (shiftId) db.employees[idx].shiftId = shiftId;
  if (status) db.employees[idx].status = status;
  writeDB(db);
  res.json({ message: 'Data karyawan diperbarui' });
});

app.delete('/api/employees/:id', authMiddleware, adminOnly, (req, res) => {
  const db = readDB();
  const emp = db.employees.find(e => e.id === req.params.id);
  if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
  db.employees = db.employees.filter(e => e.id !== req.params.id);
  db.users = db.users.filter(u => u.id !== emp.userId);
  db.attendance = db.attendance.filter(a => a.employeeId !== req.params.id);
  writeDB(db);
  res.json({ message: 'Karyawan dihapus' });
});

// ============ ATTENDANCE ROUTES ============
app.get('/api/attendance', authMiddleware, (req, res) => {
  const db = readDB();
  const { employeeId, tanggal, startDate, endDate } = req.query;
  let records = db.attendance;
  if (employeeId) records = records.filter(a => a.employeeId === employeeId);
  if (tanggal) records = records.filter(a => a.tanggal === tanggal);
  if (startDate && endDate) records = records.filter(a => a.tanggal >= startDate && a.tanggal <= endDate);
  records = records.map(a => { const emp = db.employees.find(e => e.id === a.employeeId); return { ...a, employee: emp || null }; });
  res.json(records);
});

app.post('/api/attendance/clockin', authMiddleware, (req, res) => {
  const db = readDB();
  const employee = db.employees.find(e => e.userId === req.user.id);
  if (!employee) return res.status(404).json({ error: 'Data karyawan tidak ditemukan' });
  const today = new Date().toISOString().split('T')[0];
  if (db.attendance.find(a => a.employeeId === employee.id && a.tanggal === today)) return res.status(400).json({ error: 'Anda sudah clock in hari ini' });
  const now = new Date();
  const jamMasuk = now.toTimeString().split(' ')[0].substring(0, 5);
  const attendanceId = generateId('ATT');
  db.attendance.push({ id: attendanceId, employeeId: employee.id, tanggal: today, jamMasuk, jamPulang: null, status: 'hadir', keterangan: '', createdAt: now.toISOString() });
  writeDB(db);
  res.json({ message: 'Clock In berhasil', jamMasuk, attendanceId });
});

app.post('/api/attendance/clockout', authMiddleware, (req, res) => {
  const db = readDB();
  const employee = db.employees.find(e => e.userId === req.user.id);
  if (!employee) return res.status(404).json({ error: 'Data karyawan tidak ditemukan' });
  const today = new Date().toISOString().split('T')[0];
  const idx = db.attendance.findIndex(a => a.employeeId === employee.id && a.tanggal === today);
  if (idx === -1) return res.status(400).json({ error: 'Anda belum clock in hari ini' });
  if (db.attendance[idx].jamPulang) return res.status(400).json({ error: 'Anda sudah clock out hari ini' });
  const jamPulang = new Date().toTimeString().split(' ')[0].substring(0, 5);
  db.attendance[idx].jamPulang = jamPulang;
  writeDB(db);
  res.json({ message: 'Clock Out berhasil', jamPulang });
});

app.post('/api/attendance/status', authMiddleware, adminOnly, (req, res) => {
  const db = readDB();
  const { employeeId, tanggal, status, keterangan } = req.body;
  const today = tanggal || new Date().toISOString().split('T')[0];
  let idx = db.attendance.findIndex(a => a.employeeId === employeeId && a.tanggal === today);
  if (idx === -1) {
    db.attendance.push({ id: generateId('ATT'), employeeId, tanggal: today, jamMasuk: '-', jamPulang: '-', status, keterangan: keterangan || '', createdAt: new Date().toISOString() });
  } else {
    db.attendance[idx].status = status;
    db.attendance[idx].keterangan = keterangan || db.attendance[idx].keterangan;
  }
  writeDB(db);
  res.json({ message: 'Status absensi diperbarui' });
});

// ============ DASHBOARD STATS ============
app.get('/api/dashboard/stats', authMiddleware, adminOnly, (req, res) => {
  const db = readDB();
  const today = new Date().toISOString().split('T')[0];
  const todayAttendance = db.attendance.filter(a => a.tanggal === today);
  const totalKaryawan = db.employees.length;
  const hadir = todayAttendance.filter(a => a.status === 'hadir').length;
  const izinSakit = todayAttendance.filter(a => a.status === 'izin' || a.status === 'sakit').length;
  const tidakHadir = totalKaryawan - hadir - izinSakit;
  res.json({ totalKaryawan, hadir, tidakHadir, izinSakit, tanggal: today });
});

// ============ SHIFT ROUTES ============
app.get('/api/shifts', authMiddleware, (req, res) => {
  const db = readDB();
  res.json(db.shifts);
});

app.post('/api/shifts', authMiddleware, adminOnly, (req, res) => {
  const db = readDB();
  const { nama, jamMulai, jamSelesai, warna } = req.body;
  const shiftId = generateId('SHF');
  db.shifts.push({ id: shiftId, nama, jamMulai, jamSelesai, warna: warna || '#3B82F6' });
  writeDB(db);
  res.json({ message: 'Shift ditambahkan', shiftId });
});

// ============ SHIFT REQUEST ROUTES ============
app.post('/api/shift-requests', authMiddleware, (req, res) => {
  const db = readDB();
  const employee = db.employees.find(e => e.userId === req.user.id);
  if (!employee) return res.status(404).json({ error: 'Data karyawan tidak ditemukan' });
  const { requestedShiftId, alasan } = req.body;
  db.shiftRequests.push({ id: generateId('SHR'), employeeId: employee.id, currentShiftId: employee.shiftId, requestedShiftId, alasan: alasan || '', status: 'pending', createdAt: new Date().toISOString() });
  writeDB(db);
  res.json({ message: 'Request pergantian shift berhasil dikirim' });
});

app.get('/api/shift-requests', authMiddleware, (req, res) => {
  const db = readDB();
  const requests = db.shiftRequests.map(r => {
    const emp = db.employees.find(e => e.id === r.employeeId);
    const currentShift = db.shifts.find(s => s.id === r.currentShiftId);
    const requestedShift = db.shifts.find(s => s.id === r.requestedShiftId);
    return { ...r, employee: emp, currentShift, requestedShift };
  });
  res.json(requests);
});

app.put('/api/shift-requests/:id', authMiddleware, adminOnly, (req, res) => {
  const db = readDB();
  const idx = db.shiftRequests.findIndex(r => r.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Request tidak ditemukan' });
  const { status } = req.body;
  db.shiftRequests[idx].status = status;
  if (status === 'approved') {
    const empIdx = db.employees.findIndex(e => e.id === db.shiftRequests[idx].employeeId);
    if (empIdx !== -1) db.employees[empIdx].shiftId = db.shiftRequests[idx].requestedShiftId;
  }
  writeDB(db);
  res.json({ message: `Request ${status}` });
});

// ============ MY PROFILE ============
app.get('/api/me', authMiddleware, (req, res) => {
  const db = readDB();
  const user = db.users.find(u => u.id === req.user.id);
  const employee = db.employees.find(e => e.userId === req.user.id);
  const shift = employee ? db.shifts.find(s => s.id === employee.shiftId) : null;
  if (!user) return res.status(404).json({ error: 'User tidak ditemukan' });
  res.json({ id: user.id, nama: user.nama, email: user.email, role: user.role, employee, shift });
});

// ============ CHANGE PASSWORD ============
app.put('/api/me/password', authMiddleware, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Password lama dan baru harus diisi' });
    if (newPassword.length < 6) return res.status(400).json({ error: 'Password baru minimal 6 karakter' });
    const db = readDB();
    const user = db.users.find(u => u.id === req.user.id);
    if (!user) return res.status(404).json({ error: 'User tidak ditemukan' });
    const validPassword = await bcrypt.compare(currentPassword, user.password);
    if (!validPassword) return res.status(400).json({ error: 'Password lama salah' });
    user.password = await bcrypt.hash(newPassword, 10);
    writeDB(db);
    res.json({ message: 'Password berhasil diubah' });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ UPDATE PROFILE ============
app.put('/api/me/profile', authMiddleware, async (req, res) => {
  try {
    const { nama, noTelpon } = req.body;
    const db = readDB();
    const user = db.users.find(u => u.id === req.user.id);
    if (!user) return res.status(404).json({ error: 'User tidak ditemukan' });
    if (nama) user.nama = nama;
    const employee = db.employees.find(e => e.userId === req.user.id);
    if (employee) { if (nama) employee.nama = nama; if (noTelpon) employee.noTelpon = noTelpon; }
    writeDB(db);
    res.json({ message: 'Profil berhasil diperbarui' });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ ADMIN: RESET PASSWORD KARYAWAN ============
app.put('/api/admin/employees/:id/reset-password', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { newPassword } = req.body;
    const db = readDB();
    const emp = db.employees.find(e => e.id === req.params.id);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan' });
    const user = db.users.find(u => u.id === emp.userId);
    if (!user) return res.status(404).json({ error: 'User tidak ditemukan' });
    user.password = await bcrypt.hash(newPassword || 'karyawan123', 10);
    writeDB(db);
    res.json({ message: 'Password karyawan berhasil di-reset' });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// ============ ADMIN: RESET DATABASE ============
app.post('/api/admin/reset-database', authMiddleware, adminOnly, async (req, res) => {
  try {
    const hashedPassword = await bcrypt.hash('admin123', 10);
    const freshDB = {
      users: [{ id: 'USRADMIN001', nama: 'Administrator', email: 'admin@company.com', password: hashedPassword, role: 'admin', createdAt: new Date().toISOString() }],
      employees: [], attendance: [],
      shifts: [
        { id: 'SHF001', nama: 'Shift Pagi', jamMulai: '07:00', jamSelesai: '15:00', warna: '#F59E0B' },
        { id: 'SHF002', nama: 'Shift Siang', jamMulai: '14:00', jamSelesai: '22:00', warna: '#3B82F6' },
        { id: 'SHF003', nama: 'Shift Malam', jamMulai: '22:00', jamSelesai: '06:00', warna: '#8B5CF6' }
      ],
      shiftRequests: []
    };
    writeDB(freshDB);
    res.json({ message: 'Database berhasil di-reset ke kondisi awal' });
  } catch (err) { res.status(500).json({ error: 'Server error: ' + err.message }); }
});

// Export for Vercel serverless
module.exports = app;
