require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const path = require('path');
const logger = require('./src/utils/logger');
const ipGuard = require('./src/middleware/ipGuard');

const authRoutes = require('./src/routes/auth');
const itemRoutes = require('./src/routes/items');
const invoiceRoutes = require('./src/routes/invoices');
const userRoutes = require('./src/routes/users');
const auditRoutes = require('./src/routes/audit');
const katalogRoutes = require('./src/routes/katalog');
const notifikasiRoutes = require('./src/routes/notifikasi');
const cabangRoutes = require('./src/routes/cabang');
const barangArtRoutes = require('./src/routes/barangArt');
const cukimRoutes = require('./src/routes/cukim');
const katalogPublikRoutes = require('./src/routes/katalogPublik');
const pengaturanRoutes = require('./src/routes/pengaturan');

// ── Validasi environment variable wajib saat startup ──
const requiredEnv = ['DATABASE_URL', 'JWT_SECRET'];
const missingEnv = requiredEnv.filter(key => !process.env[key]);
if (missingEnv.length > 0) {
  console.error(`FATAL: Environment variable wajib tidak ditemukan: ${missingEnv.join(', ')}`);
  process.exit(1);
}
const isProduction = process.env.NODE_ENV === 'production';
if (isProduction && !process.env.FRONTEND_URL) {
  console.error('FATAL: FRONTEND_URL wajib di-set pada environment production');
  process.exit(1);
}
if (isProduction && process.env.JWT_SECRET.length < 32) {
  console.error('FATAL: JWT_SECRET terlalu lemah untuk production (minimal 32 karakter)');
  process.exit(1);
}

const app = express();

// ── Trust proxy (penting untuk akurasi req.ip & proteksi brute-force) ──
// X-Forwarded-For HANYA dipercaya bila request datang dari proxy tepercaya.
// Atur lewat env TRUST_PROXY:
//   (kosong)      → 1   : percaya 1 hop (reverse proxy langsung) — default, perilaku lama
//   angka         → N   : percaya N hop proxy
//   "false"       → matikan (pakai IP koneksi langsung; abaikan X-Forwarded-For)
//   "true"        → percaya semua proxy (JANGAN dipakai di production)
//   daftar IP/CIDR→ hanya proxy pada alamat ini yang dipercaya, contoh "127.0.0.1,10.0.0.0/8"
function parseTrustProxy(raw) {
  if (raw === undefined || raw === '') return 1;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (/^\d+$/.test(raw)) return parseInt(raw, 10);
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}
app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));

// Parser query 'simple' → semua query param selalu string (M-02).
// Mencegah injeksi objek filter Prisma via ?status[not]=x atau ?search[startsWith]=…
app.set('query parser', 'simple');

// L-06: parameter query yang diulang (mis. ?status=A&status=B) menghasilkan array.
// Array yang masuk ke filter kesetaraan Prisma memicu validation error → 500 tidak rapi.
// Ratakan ke nilai terakhir agar selalu berupa string tunggal.
app.use((req, res, next) => {
  if (req.query) {
    for (const k of Object.keys(req.query)) {
      if (Array.isArray(req.query[k])) req.query[k] = req.query[k][req.query[k].length - 1];
    }
  }
  next();
});

// ── Security headers ──
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }, // izinkan gambar katalog di-load frontend
}));

// ── CORS ──
const allowedOrigin = process.env.FRONTEND_URL || (isProduction ? false : 'http://localhost:5173');
app.use(cors({
  origin: allowedOrigin,
  credentials: true,
}));

// ── HTTP access log (morgan → winston, tersimpan di logs/combined.log) ──
app.use(morgan(isProduction ? 'combined' : 'dev', { stream: logger.stream }));

// ── Body parser (limit diturunkan dari 50mb ke 10mb) ──
// L-04: batas body JSON diturunkan ke 1 MB (payload terbesar = penjualan maks 500 item,
// jauh di bawah 1 MB). Import Excel memakai multipart/form-data (multer, batas 10 MB),
// tidak terpengaruh batas ini.
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// ── Rate limiting global ──
const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 menit
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Terlalu banyak permintaan, coba lagi nanti.' },
});
app.use('/api', apiLimiter);

// ── Proteksi brute-force: tolak setiap request dari IP yang terblokir ──
// Dicek sebelum semua route /api. Lihat src/services/bruteForce.js.
app.use('/api', ipGuard);

// ── Rate limiting ketat khusus login (brute-force protection) ──
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 menit
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { success: false, message: 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.' },
});
app.use('/api/auth/login', loginLimiter);

// Serve uploaded images — hanya ekstensi gambar, dengan header anti-XSS (C-02).
// File non-gambar (mis. .html/.js/.svg yang lolos ke disk) tidak akan pernah disajikan,
// dan setiap file dikirim dengan CSP ketat + nosniff sehingga tidak bisa dieksekusi
// sebagai script di origin aplikasi walau sempat ter-upload.
const ALLOWED_UPLOAD_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
app.use(
  '/uploads',
  (req, res, next) => {
    const ext = path.extname(req.path).toLowerCase();
    if (!ALLOWED_UPLOAD_EXT.has(ext)) {
      return res.status(404).json({ success: false, message: 'File tidak ditemukan' });
    }
    next();
  },
  express.static(path.join(__dirname, 'uploads'), {
    setHeaders: (res) => {
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'inline');
    },
  })
);

app.use('/api/auth', authRoutes);
app.use('/api/items', itemRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/users', userRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/katalog', katalogRoutes);
app.use('/api/notifikasi', notifikasiRoutes);
app.use('/api/cabang', cabangRoutes);
app.use('/api/barang-art', barangArtRoutes);
app.use('/api/cukim', cukimRoutes);
// Pengaturan aplikasi: /publik (nomor WhatsApp utk katalog publik) & admin (ubah).
app.use('/api/pengaturan', pengaturanRoutes);
// Katalog elektronik publik — tanpa autentikasi (bisa diakses siapa saja).
// L-07: rate-limit lebih ketat khusus endpoint publik (selain apiLimiter global),
// karena endpoint ini menjalankan LIKE + DISTINCT atas seluruh stok tiap request.
const katalogPublikLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 menit
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Terlalu banyak permintaan, coba lagi nanti.' },
});
app.use('/api/katalog-elektronik', katalogPublikLimiter, katalogPublikRoutes);

app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', message: 'Dashboard SMT Backend Running', timestamp: new Date() });
});

app.use((err, req, res, next) => {
  logger.error(err.stack || err.message || String(err));

  // L-06: error upload multer (ukuran/tipe file) & error 4xx yang disengaja → balas 400
  // dengan pesan jelas, bukan 500 generik.
  if (err && err.name === 'MulterError') {
    err.status = 400;
    if (err.code === 'LIMIT_FILE_SIZE') err.message = 'Ukuran file melebihi batas yang diizinkan';
    else if (err.code === 'LIMIT_FILE_COUNT') err.message = 'Jumlah file melebihi batas yang diizinkan';
  }

  const status = err.status || 500;
  const message = status < 500
    ? (err.message || 'Permintaan tidak valid')                                   // error client → tampilkan pesan
    : (isProduction ? 'Terjadi kesalahan pada server' : (err.message || 'Internal Server Error')); // error server → sembunyikan di production
  res.status(status).json({ success: false, message });
});

const PORT = process.env.PORT || 5000;
// M-01: default bind HANYA ke 127.0.0.1 agar API tidak terjangkau langsung dari
// internet (hanya lewat reverse proxy Apache/Nginx di server yang sama). Bila backend
// perlu diakses dari host lain, set HOST=0.0.0.0 di .env (dan lindungi dengan firewall).
const HOST = process.env.HOST || '127.0.0.1';
const server = app.listen(PORT, HOST, () => {
  logger.info(`Server berjalan di ${HOST}:${PORT}`);
  logger.info(`Environment: ${process.env.NODE_ENV || 'development'}`);
  // Nyalakan penjadwal sinkronisasi katalog otomatis (jika diaktifkan di .env)
  try {
    require('./src/services/scheduler').startSchedulers();
  } catch (err) {
    logger.error(`Gagal memulai penjadwal: ${err.message}`);
  }
});

// ── Graceful shutdown ──
const prisma = require('./src/utils/prisma');
const shutdown = async (signal) => {
  logger.info(`${signal} diterima, menutup server dengan graceful...`);
  server.close(async () => {
    await prisma.$disconnect();
    logger.info('Server dan koneksi database ditutup.');
    process.exit(0);
  });
  // Paksa keluar jika tidak selesai dalam 10 detik
  setTimeout(() => {
    logger.error('Tidak bisa menutup dengan bersih, memaksa keluar.');
    process.exit(1);
  }, 10000);
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
