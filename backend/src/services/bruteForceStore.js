// Lapisan akses data untuk proteksi brute-force (implementasi Prisma/MySQL).
// Semua logika keputusan ada di services/bruteForce.js; file ini hanya baca/tulis DB.
// Antarmuka yang sama di-mock dengan store in-memory pada test (lihat test/).
const prisma = require('../utils/prisma');
const logger = require('../utils/logger');

module.exports = {
  // Catat satu percobaan login (append-only) untuk audit/forensik.
  async recordAttempt({ ip, identifier, success, at }) {
    await prisma.loginAttempt.create({
      data: { ip, identifier, success, createdAt: at },
    });
  },

  // Tambah hitungan kegagalan untuk (ip, identifier) secara ATOMIK.
  // "INSERT ... ON DUPLICATE KEY UPDATE" dijalankan sebagai satu operasi di MySQL,
  // sehingga tetap akurat walau banyak request gagal datang bersamaan untuk
  // pasangan (ip, identifier) yang sama (tidak ada lost update).
  // Bila jendela lama sudah lewat (window_start_at < windowStart), hitungan direset ke 1.
  async incrementFailure({ ip, identifier, now, windowStart }) {
    await prisma.$executeRaw`
      INSERT INTO rate_limits (ip, identifier, failure_count, window_start_at, last_failure_at)
      VALUES (${ip}, ${identifier}, 1, ${now}, ${now})
      ON DUPLICATE KEY UPDATE
        failure_count   = IF(window_start_at < ${windowStart}, 1, failure_count + 1),
        window_start_at = IF(window_start_at < ${windowStart}, ${now}, window_start_at),
        last_failure_at = ${now}
    `;
  },

  // Hapus penghitung sebuah identifier (dipakai saat login berhasil → reset deret gagal).
  async clearIdentifier({ ip, identifier }) {
    await prisma.rateLimit.deleteMany({ where: { ip, identifier } });
  },

  // Jumlah identifier berbeda pada IP ini yang, dalam jendela berjalan, sudah
  // gagal >= minFailures kali. Karena (ip, identifier) unik, setiap baris = 1 identifier.
  async countQualifyingIdentifiers({ ip, minFailures, windowStart }) {
    return prisma.rateLimit.count({
      where: {
        ip,
        failureCount: { gte: minFailures },
        windowStartAt: { gte: windowStart },
      },
    });
  },

  // Blokir IP. Idempoten: jika sudah terblokir, alasan & waktu awal dipertahankan.
  async block({ ip, reason, now }) {
    try {
      await prisma.blockedIp.create({ data: { ip, reason, createdAt: now } });
    } catch (err) {
      // P2002 = unique violation → IP sudah diblokir oleh request lain yang balapan. Abaikan.
      if (err && err.code === 'P2002') return;
      throw err;
    }
  },

  async isBlocked(ip) {
    const n = await prisma.blockedIp.count({ where: { ip } });
    return n > 0;
  },

  // Buka blokir: hapus baris blocked_ips DAN reset hitungan rate_limits milik IP.
  // Keduanya dalam satu transaksi agar konsisten. Log login_attempts sengaja
  // dipertahankan sebagai jejak audit.
  async unblock(ip) {
    await prisma.$transaction([
      prisma.rateLimit.deleteMany({ where: { ip } }),
      prisma.blockedIp.deleteMany({ where: { ip } }),
    ]);
    logger.info(`Brute-force: IP ${ip} di-unblock, hitungan rate_limits direset.`);
  },
};
