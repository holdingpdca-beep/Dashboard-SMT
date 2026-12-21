// Middleware: tolak request dari IP yang ada di blocked_ips.
// Dicek LIVE ke DB setiap request (tanpa cache) sehingga menghapus baris di
// blocked_ips langsung memulihkan akses IP tersebut pada request berikutnya.
//
// req.ip mengikuti setelan Express 'trust proxy' (lihat server.js): X-Forwarded-For
// hanya dipercaya bila berasal dari proxy tepercaya yang dikonfigurasi di TRUST_PROXY.
const bruteForce = require('../services/bruteForce');
const logger = require('../utils/logger');

module.exports = async function ipGuard(req, res, next) {
  try {
    if (await bruteForce.isIpBlocked(req.ip)) {
      return res.status(403).json({
        success: false,
        message: 'Akses dari IP Anda diblokir sementara karena aktivitas login mencurigakan. Hubungi administrator.',
      });
    }
    return next();
  } catch (err) {
    // Fail-open: bila pengecekan DB gagal, jangan kunci seluruh aplikasi.
    logger.error(`ipGuard gagal memeriksa blokir IP: ${err.message}`);
    return next();
  }
};
