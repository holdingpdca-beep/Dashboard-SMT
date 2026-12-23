const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const OSS = require('ali-oss');
const logger = require('./logger');

// ── Whitelist tipe gambar (C-02) ──
// Ekstensi file DITENTUKAN SERVER dari mimetype, bukan dari nama file client.
const IMAGE_TYPES = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

// Verifikasi "magic bytes" agar isi file benar-benar gambar
// (bukan HTML/JS/SVG yang dibungkus dengan mimetype palsu).
function cocokMagicBytes(buffer, mimetype) {
  if (!buffer || buffer.length < 12) return false;
  switch (mimetype) {
    case 'image/jpeg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/png':
      return (
        buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
        buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
      );
    case 'image/webp':
      // "RIFF"...."WEBP"
      return (
        buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP'
      );
    default:
      return false;
  }
}

// ── Deteksi konfigurasi OSS ──
// Jika kredensial Alibaba Cloud OSS tersedia, gambar disimpan di cloud.
// Jika tidak, otomatis fallback ke penyimpanan disk lokal (uploads/).
const ossEnabled = !!(
  process.env.OSS_ACCESS_KEY_ID &&
  process.env.OSS_ACCESS_KEY_SECRET &&
  process.env.OSS_BUCKET &&
  (process.env.OSS_REGION || process.env.OSS_ENDPOINT)
);

// Bila true, JANGAN set ACL public-read per-objek — andalkan Bucket Policy
// (GetObject anonim utk prefix katalog/* & barang-art/*). Set OSS_SKIP_OBJECT_ACL=true
// setelah Bucket Policy dipasang agar upload tidak mencoba ACL yang akan ditolak.
const ossSkipObjectAcl = process.env.OSS_SKIP_OBJECT_ACL === 'true';

let ossClient = null;
if (ossEnabled) {
  ossClient = new OSS({
    region: process.env.OSS_REGION,
    accessKeyId: process.env.OSS_ACCESS_KEY_ID,
    accessKeySecret: process.env.OSS_ACCESS_KEY_SECRET,
    bucket: process.env.OSS_BUCKET,
    ...(process.env.OSS_ENDPOINT && { endpoint: process.env.OSS_ENDPOINT }),
    secure: true,
  });
  logger.info(`Penyimpanan gambar: Alibaba Cloud OSS (bucket: ${process.env.OSS_BUCKET})`);
} else {
  logger.info('Penyimpanan gambar: disk lokal (uploads/) — kredensial OSS tidak ditemukan');
}

// Base URL publik untuk membangun URL gambar OSS.
// Jika tidak diisi, dibangun otomatis dari bucket + endpoint.
const ossPublicBase =
  process.env.OSS_PUBLIC_BASE_URL ||
  (ossEnabled && process.env.OSS_ENDPOINT
    ? process.env.OSS_ENDPOINT.replace('https://', `https://${process.env.OSS_BUCKET}.`)
    : null);

// Masa berlaku signed URL gambar OSS (detik). Default 1 jam. Minimal 60 detik.
// Atur lewat env OSS_SIGNED_URL_EXPIRES bila ingin lebih lama (mis. 86400 = 1 hari).
const OSS_SIGNED_URL_EXPIRES = Math.max(60, parseInt(process.env.OSS_SIGNED_URL_EXPIRES, 10) || 3600);

const LOCAL_ROOT = path.join(__dirname, '../..');

/**
 * Ubah nilai kolom `gambar` (dari DB) menjadi URL yang bisa diakses browser.
 * - Gambar OSS (bucket private): kembalikan SIGNED URL yang menyertakan parameter
 *   OSSAccessKeyId, Expires, dan Signature, sehingga foto tetap bisa ditampilkan
 *   walau bucket tidak publik (tanpa perlu Bucket Policy GetObject anonim).
 * - Gambar lokal (/uploads/...) atau nilai lain: dikembalikan apa adanya
 *   (di-serve oleh express static).
 *
 * Sinkron (ali-oss signatureUrl bersifat sinkron) & tidak pernah melempar error:
 * bila gagal menandatangani, nilai asli dikembalikan agar respons tetap jalan.
 * @param {string|null|undefined} gambar - nilai kolom gambar dari DB
 * @returns {string|null|undefined} URL siap pakai untuk <img src>
 */
function signedGambarUrl(gambar) {
  if (!gambar || typeof gambar !== 'string') return gambar;
  // Hanya tanda tangani objek OSS milik kita (URL diawali base publik OSS).
  if (!ossClient || !ossPublicBase || !gambar.startsWith(ossPublicBase + '/')) return gambar;
  try {
    const key = gambar.slice(ossPublicBase.length + 1); // buang "base/"
    if (!key || key.includes('..')) return gambar;
    // Hasilkan URL bertanda tangan sementara: ...?OSSAccessKeyId=...&Expires=...&Signature=...
    return ossClient.signatureUrl(key, { expires: OSS_SIGNED_URL_EXPIRES });
  } catch (err) {
    logger.error(`Gagal membuat signed URL untuk "${gambar}": ${err.message}`);
    return gambar;
  }
}

/**
 * Simpan file gambar (buffer dari multer memoryStorage).
 * @param {object} file - req.file dari multer (harus punya .buffer, .originalname, .mimetype)
 * @param {string} folder - subfolder tujuan (mis. 'katalog')
 * @returns {Promise<string>} URL/path gambar yang disimpan ke DB
 */
async function simpanGambar(file, folder = 'katalog') {
  // Ekstensi dari mimetype yang di-whitelist — JANGAN percaya file.originalname (C-02)
  const ext = IMAGE_TYPES[file.mimetype];
  if (!ext) {
    throw new Error('Tipe gambar tidak diizinkan (hanya JPG, PNG, WEBP)');
  }
  // Pastikan isi file benar-benar gambar sesuai mimetype-nya
  if (!cocokMagicBytes(file.buffer, file.mimetype)) {
    throw new Error('File bukan gambar yang valid');
  }

  // Nama acak (UUID-like) agar tidak bisa ditebak/dienumerasi (L-08)
  const filename = `${folder}_${crypto.randomUUID()}${ext}`;
  const key = `${folder}/${filename}`;

  if (ossEnabled) {
    const baseHeaders = { 'Cache-Control': 'public, max-age=31536000' };

    if (ossSkipObjectAcl) {
      // Mode disarankan: bucket Private + Bucket Policy mengizinkan GetObject anonim
      // khusus prefix katalog/* & barang-art/*. Tidak perlu (dan tidak boleh) set ACL
      // per-objek, cukup upload biasa.
      await ossClient.put(key, file.buffer, { mime: file.mimetype, headers: baseHeaders });
      return `${ossPublicBase}/${key}`;
    }

    try {
      // Coba set objek publik per-objek agar bisa langsung tampil di <img src>.
      await ossClient.put(key, file.buffer, {
        mime: file.mimetype,
        headers: { ...baseHeaders, 'x-oss-object-acl': 'public-read' },
      });
    } catch (e) {
      // Bila bucket menolak penetapan ACL publik per-objek, upload ulang TANPA header
      // ACL — objek mewarisi ACL bucket (idealnya bucket Private + Bucket Policy
      // GetObject anonim utk prefix katalog/* & barang-art/* saja). Pesan penolakan OSS
      // bervariasi, antara lain:
      //   - "Put public object acl is not allowed..."        (Block Public Access aktif)
      //   - "You have no right to access this object because of bucket acl." (ACL privat /
      //      RAM user tanpa izin PutObjectAcl)
      // L-10: tetap HANYA tangani penolakan yang jelas terkait ACL. Error lain
      // (mis. kredensial salah) dibiarkan naik agar gejala aslinya tidak tertutup.
      const msg = String(e && (e.message || e.code) || '');
      const aclDenied =
        /acl is not allowed/i.test(msg) ||
        /because of bucket acl/i.test(msg) ||
        /block public access/i.test(msg);
      if (aclDenied) {
        await ossClient.put(key, file.buffer, { mime: file.mimetype, headers: baseHeaders });
      } else {
        throw e;
      }
    }
    return `${ossPublicBase}/${key}`;
  }

  // Fallback disk lokal
  const dir = path.join(LOCAL_ROOT, 'uploads', folder);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), file.buffer);
  return `/uploads/${folder}/${filename}`;
}

/**
 * Hapus gambar berdasarkan nilai yang tersimpan di DB.
 * Otomatis mengenali apakah gambar ada di OSS (URL penuh) atau disk lokal (/uploads/...).
 * @param {string} gambar - nilai kolom gambar dari DB
 */
async function hapusGambar(gambar) {
  if (!gambar || typeof gambar !== 'string') return;

  try {
    // Gambar OSS: URL penuh diawali base publik OSS.
    // M-01: hanya izinkan key di dalam folder yang kita kelola (katalog/)
    // dan tanpa komponen traversal ("..") — cegah penghapusan objek arbitrer.
    if (ossPublicBase && gambar.startsWith(ossPublicBase + '/')) {
      const key = gambar.slice(ossPublicBase.length + 1); // buang "base/"
      if (ossClient && key && !key.includes('..') && /^(katalog|barang-art)\//.test(key)) {
        await ossClient.delete(key);
      }
      return;
    }
    // Gambar lokal: path relatif /uploads/...
    // M-01: resolve path lalu pastikan TETAP di dalam folder uploads/.
    // path.join menormalisasi "..", sehingga "/uploads/../.env" bisa menunjuk
    // ke file di luar uploads. Guard di bawah menolak path seperti itu.
    if (gambar.startsWith('/uploads/')) {
      const uploadsRoot = path.join(LOCAL_ROOT, 'uploads') + path.sep;
      const localPath = path.resolve(LOCAL_ROOT, '.' + gambar);
      if (!localPath.startsWith(uploadsRoot)) return; // tolak traversal keluar uploads
      if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
    }
  } catch (err) {
    // Kegagalan hapus gambar tidak boleh menggagalkan operasi utama
    logger.error(`Gagal menghapus gambar "${gambar}": ${err.message}`);
  }
}

module.exports = { simpanGambar, hapusGambar, signedGambarUrl, ossEnabled, IMAGE_TYPES };
