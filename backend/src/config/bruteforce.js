// Konfigurasi proteksi brute-force login berbasis IP.
// SEMUA ambang diambil dari environment variable agar bisa diatur tanpa ubah kode.
//
//   BF_ENABLED                 "false" untuk menonaktifkan seluruh proteksi (default: aktif)
//   BF_DISTINCT_IDENTIFIERS    jumlah NIK/email berbeda yang memicu blokir (default: 3)
//   BF_FAILURES_PER_IDENTIFIER kegagalan minimal per identifier agar ikut dihitung (default: 3)
//   BF_WINDOW_MS               panjang jendela waktu dalam milidetik (default: 86400000 = 1 hari)

function toPositiveInt(value, fallback) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const config = {
  enabled: process.env.BF_ENABLED !== 'false',
  distinctIdentifiers: toPositiveInt(process.env.BF_DISTINCT_IDENTIFIERS, 3),
  failuresPerIdentifier: toPositiveInt(process.env.BF_FAILURES_PER_IDENTIFIER, 3),
  windowMs: toPositiveInt(process.env.BF_WINDOW_MS, 24 * 60 * 60 * 1000),
};

module.exports = config;
