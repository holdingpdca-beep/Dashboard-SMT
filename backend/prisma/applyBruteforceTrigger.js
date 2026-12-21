// Memasang trigger MySQL: saat baris di blocked_ips DIHAPUS (lewat aplikasi
// MAUPUN langsung di database), hitungan rate_limits milik IP itu ikut dihapus
// (reset). Dengan begitu, syarat "hapus baris blocked_ips → IP langsung bisa
// akses lagi & rate_limits-nya direset" tetap terpenuhi walau unblock dilakukan
// manual di DB, bukan lewat fungsi unblockIp.
//
// Jalankan sekali setelah tabel dibuat:  node prisma/applyBruteforceTrigger.js
// (idempoten — aman dijalankan berulang).
const prisma = require('../src/utils/prisma');

async function main() {
  await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS trg_blocked_ips_after_delete');
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER trg_blocked_ips_after_delete
    AFTER DELETE ON blocked_ips
    FOR EACH ROW
      DELETE FROM rate_limits WHERE ip = OLD.ip
  `);
  console.log('Trigger trg_blocked_ips_after_delete berhasil dipasang.');
}

main()
  .catch((e) => {
    console.error('Gagal memasang trigger:', e.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
