const mongoose = require('mongoose');

let isConnected = false;

async function connectDB() {
  if (isConnected) return;
  
  const MONGODB_URI = process.env.MONGODB_URI;
  if (!MONGODB_URI) throw new Error('MONGODB_URI tidak ditemukan di environment variables');

  try {
    await mongoose.connect(MONGODB_URI, {
      dbName: 'absensi-karyawan',
      bufferCommands: false,
    });
    isConnected = true;
    console.log('MongoDB connected');
  } catch (err) {
    console.error('MongoDB connection error:', err);
    throw err;
  }
}

// Single document schema - stores entire app state like the JSON file
const DbStateSchema = new mongoose.Schema({
  _id: { type: String, default: 'main' },
  users: { type: Array, default: [] },
  employees: { type: Array, default: [] },
  attendance: { type: Array, default: [] },
  shifts: { type: Array, default: [] },
  requests: { type: Array, default: [] },
  announcements: { type: Array, default: [] },
  auditLogs: { type: Array, default: [] }
}, { minimize: false, versionKey: false });

const DbState = mongoose.models.DbState || mongoose.model('DbState', DbStateSchema);

// Default data for fresh database
const bcrypt = require('bcryptjs');

async function getDefaultDB() {
  const hashedPassword = await bcrypt.hash('admin123', 10);
  return {
    _id: 'main',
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
    auditLogs: []
  };
}

async function readDB() {
  await connectDB();
  let doc = await DbState.findById('main').lean();
  if (!doc) {
    // First time - seed with default data
    const defaultData = await getDefaultDB();
    doc = await DbState.create(defaultData);
    doc = doc.toObject();
    console.log('Database seeded with default data');
  }
  // Ensure all collections exist
  if (!doc.requests) doc.requests = [];
  if (!doc.announcements) doc.announcements = [];
  if (!doc.auditLogs) doc.auditLogs = [];
  return doc;
}

async function writeDB(data) {
  await connectDB();
  const updateData = { ...data };
  delete updateData._id;
  delete updateData.__v;
  await DbState.findByIdAndUpdate('main', updateData, { upsert: true });
}

module.exports = { connectDB, readDB, writeDB, DbState, getDefaultDB };
