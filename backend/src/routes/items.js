const express = require('express');
const multer = require('multer');
const router = express.Router();
const auth = require('../middleware/auth');
const { requireRole, ELEKTRONIK_ROLES } = require('../middleware/roleCheck');
const { handleValidation } = require('../middleware/validate');
const { createItemRules, updateItemRules, jualItemsRules, voidStrukRules } = require('../middleware/validators');
const { getItems, getItemById, createItem, updateItem, deleteItem, importExcel, exportExcel, getStats, getRiwayat, jualItems, voidStruk, exportRiwayat, getBarangRusak, markRusak, pulihkanRusak } = require('../controllers/itemController');

// Whitelist tipe file Excel untuk import
const EXCEL_MIME = [
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // .xlsx
  'application/vnd.ms-excel', // .xls
];
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const okExt = /\.(xlsx|xls)$/i.test(file.originalname);
    if (EXCEL_MIME.includes(file.mimetype) || okExt) cb(null, true);
    else cb(new Error('Hanya file Excel (.xlsx, .xls) yang diizinkan'));
  },
});

// Modul elektronik hanya untuk ADMIN/SUPER_USER/USER — KATALOG_USER dikecualikan (H-01)
router.use(auth, requireRole(...ELEKTRONIK_ROLES));

router.get('/stats', getStats);
router.get('/export', exportExcel);
// M-03: export riwayat (berisi data pribadi pelanggan) hanya untuk ADMIN/SUPER_USER
router.get('/riwayat/export', requireRole('ADMIN', 'SUPER_USER'), exportRiwayat);
router.get('/riwayat', getRiwayat);
// Barang Rusak — daftar bisa dilihat semua role elektronik; aksi hanya ADMIN/SUPER_USER
router.get('/rusak', getBarangRusak);
router.post('/jual', jualItemsRules, handleValidation, jualItems);
// H-02: pembatalan (void) penjualan hanya untuk ADMIN
router.post('/struk/:nomorStruk/void', requireRole('ADMIN'), voidStrukRules, handleValidation, voidStruk);
router.get('/', getItems);
router.get('/:id', getItemById);
router.post('/', requireRole('ADMIN', 'SUPER_USER'), createItemRules, handleValidation, createItem);
router.put('/:id', requireRole('ADMIN', 'SUPER_USER'), updateItemRules, handleValidation, updateItem);
router.delete('/:id', requireRole('ADMIN', 'SUPER_USER'), deleteItem);
// Pindahkan ke / pulihkan dari Barang Rusak (ADMIN/SUPER_USER)
router.post('/:id/rusak', requireRole('ADMIN', 'SUPER_USER'), markRusak);
router.post('/:id/pulihkan', requireRole('ADMIN', 'SUPER_USER'), pulihkanRusak);
router.post('/import/excel', requireRole('ADMIN', 'SUPER_USER'), upload.single('file'), importExcel);

module.exports = router;
