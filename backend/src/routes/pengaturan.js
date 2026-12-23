const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const { requireRole } = require('../middleware/roleCheck');
const { getPublik, getPengaturan, updatePengaturan } = require('../controllers/pengaturanController');

// ── PUBLIK (tanpa login) ──
// Dipakai katalog elektronik publik untuk menampilkan tombol WhatsApp.
router.get('/publik', getPublik);

// ── ADMIN ──
router.use(auth, requireRole('ADMIN'));
router.get('/', getPengaturan);
router.put('/', updatePengaturan);

module.exports = router;
