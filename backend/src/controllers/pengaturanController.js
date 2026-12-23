const prisma = require('../utils/prisma');
const { createAuditLog } = require('../utils/audit');

// ── Kunci pengaturan yang dikenal ──
const KEY_WA_NUMBER = 'whatsapp_number';
const KEY_WA_MESSAGE = 'whatsapp_message';

// Nilai default bila belum pernah diisi.
const DEFAULTS = {
  [KEY_WA_NUMBER]: '',
  [KEY_WA_MESSAGE]: 'Halo, saya tertarik dengan barang di Katalog Elektronik Serba Mulia Group.',
};

// Normalisasi nomor telepon Indonesia ke format internasional (hanya digit).
// Contoh: "0812-3456-7890" → "6281234567890"; "+62 812..." → "62812...".
// String kosong tetap kosong (artinya tombol WA disembunyikan).
function normalizeNomorWa(input) {
  if (!input) return '';
  let d = String(input).replace(/\D/g, ''); // buang semua non-digit
  if (!d) return '';
  if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  // kalau sudah diawali 62 atau kode negara lain, biarkan apa adanya
  return d;
}

// Ambil satu nilai pengaturan (atau default).
async function getValue(key) {
  const row = await prisma.appSetting.findUnique({ where: { key } });
  return row ? row.value : (DEFAULTS[key] ?? '');
}

// GET /api/pengaturan/publik — PUBLIK (tanpa login).
// Dipakai halaman katalog publik untuk menampilkan tombol WhatsApp.
const getPublik = async (req, res, next) => {
  try {
    const [whatsappNumber, whatsappMessage] = await Promise.all([
      getValue(KEY_WA_NUMBER),
      getValue(KEY_WA_MESSAGE),
    ]);
    res.json({ success: true, data: { whatsappNumber, whatsappMessage } });
  } catch (err) {
    next(err);
  }
};

// GET /api/pengaturan — ADMIN. Seluruh pengaturan yang bisa diubah.
const getPengaturan = async (req, res, next) => {
  try {
    const [whatsappNumber, whatsappMessage] = await Promise.all([
      getValue(KEY_WA_NUMBER),
      getValue(KEY_WA_MESSAGE),
    ]);
    res.json({ success: true, data: { whatsappNumber, whatsappMessage } });
  } catch (err) {
    next(err);
  }
};

// PUT /api/pengaturan — ADMIN. Perbarui nomor & pesan WhatsApp.
const updatePengaturan = async (req, res, next) => {
  try {
    const { whatsappNumber, whatsappMessage } = req.body;

    // Normalisasi + validasi nomor (boleh kosong untuk menonaktifkan tombol).
    const nomor = normalizeNomorWa(whatsappNumber);
    if (nomor && (nomor.length < 8 || nomor.length > 15)) {
      return res.status(400).json({ success: false, message: 'Nomor WhatsApp tidak valid (8–15 digit setelah normalisasi).' });
    }

    const pesan = typeof whatsappMessage === 'string' ? whatsappMessage.trim().slice(0, 500) : '';

    // Upsert kedua kunci.
    await prisma.$transaction([
      prisma.appSetting.upsert({
        where: { key: KEY_WA_NUMBER },
        update: { value: nomor },
        create: { key: KEY_WA_NUMBER, value: nomor },
      }),
      prisma.appSetting.upsert({
        where: { key: KEY_WA_MESSAGE },
        update: { value: pesan },
        create: { key: KEY_WA_MESSAGE, value: pesan },
      }),
    ]);

    await createAuditLog({
      userId: req.user.id,
      namaUser: req.user.nama,
      aktivitas: `UBAH PENGATURAN WHATSAPP (nomor: ${nomor || '-'})`,
      tabel: 'AppSetting',
      ipAddress: req.ip,
    });

    res.json({ success: true, message: 'Pengaturan berhasil disimpan', data: { whatsappNumber: nomor, whatsappMessage: pesan } });
  } catch (err) {
    next(err);
  }
};

module.exports = { getPublik, getPengaturan, updatePengaturan, normalizeNomorWa };
