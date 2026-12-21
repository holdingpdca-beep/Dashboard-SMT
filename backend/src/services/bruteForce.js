// Logika proteksi brute-force login berbasis IP.
//
// Aturan blokir (semua ambang dari config, lihat src/config/bruteforce.js):
//   Jika satu IP mencoba >= `distinctIdentifiers` NIK/email BERBEDA dan masing-masing
//   gagal >= `failuresPerIdentifier` kali dalam jendela `windowMs`, IP tersebut diblokir.
//
// File ini murni logika; semua akses DB lewat `store` (bisa di-mock saat test).

const defaultConfig = require('../config/bruteforce');
const defaultStore = require('./bruteForceStore');

// Normalkan identifier agar hitungan konsisten (email case-insensitive, batasi panjang kolom).
function normalizeIdentifier(identifier) {
  return String(identifier || '').trim().toLowerCase().slice(0, 191);
}

function describeWindow(windowMs) {
  const hari = windowMs / (24 * 60 * 60 * 1000);
  if (Number.isInteger(hari)) return hari === 1 ? '1 hari' : `${hari} hari`;
  const jam = Math.round(windowMs / (60 * 60 * 1000));
  return `${jam} jam`;
}

// Membuat satu instance proteksi brute-force.
//   store  : lapisan akses data (default: Prisma store)
//   config : ambang blokir (default: dari env)
//   now    : sumber waktu, bisa di-override saat test (default: jam sistem)
function createBruteForce({ store = defaultStore, config = defaultConfig, now = () => new Date() } = {}) {
  // Cek apakah IP sedang diblokir (dipakai middleware di setiap request).
  async function isIpBlocked(ip) {
    if (!config.enabled || !ip) return false;
    return store.isBlocked(ip);
  }

  // Dipanggil saat login BERHASIL: catat percobaan & reset deret gagal identifier ini.
  async function recordSuccess({ ip, identifier }) {
    if (!config.enabled || !ip) return;
    const id = normalizeIdentifier(identifier);
    const at = now();
    await store.recordAttempt({ ip, identifier: id, success: true, at });
    await store.clearIdentifier({ ip, identifier: id });
  }

  // Dipanggil saat login GAGAL: catat, tambah hitungan, lalu evaluasi ambang blokir.
  // Mengembalikan { blocked: boolean }.
  async function recordFailure({ ip, identifier }) {
    if (!config.enabled || !ip) return { blocked: false };
    const at = now();
    const id = normalizeIdentifier(identifier);
    const windowStart = new Date(at.getTime() - config.windowMs);

    await store.recordAttempt({ ip, identifier: id, success: false, at });
    await store.incrementFailure({ ip, identifier: id, now: at, windowStart });

    const qualifying = await store.countQualifyingIdentifiers({
      ip,
      minFailures: config.failuresPerIdentifier,
      windowStart,
    });

    if (qualifying >= config.distinctIdentifiers) {
      const reason =
        `Blokir otomatis: >= ${config.distinctIdentifiers} identifier berbeda, ` +
        `masing-masing gagal >= ${config.failuresPerIdentifier}x dalam ${describeWindow(config.windowMs)}.`;
      await store.block({ ip, reason: reason.slice(0, 255), now: at });
      return { blocked: true };
    }
    return { blocked: false };
  }

  // Buka blokir IP + reset hitungan rate_limits-nya.
  async function unblockIp(ip) {
    if (!ip) return;
    await store.unblock(ip);
  }

  return { isIpBlocked, recordSuccess, recordFailure, unblockIp, config };
}

// Instance default aplikasi (Prisma store + config dari env).
const singleton = createBruteForce();

module.exports = singleton;
module.exports.createBruteForce = createBruteForce;
module.exports.normalizeIdentifier = normalizeIdentifier;
