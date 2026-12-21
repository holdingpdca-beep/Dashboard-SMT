'use strict';
// Test proteksi brute-force (skenario blokir & unblock + akurasi hitungan).
// Memakai store in-memory yang meniru kontrak bruteForceStore.js, sehingga test
// deterministik dan tidak butuh koneksi MySQL. Penghitung di store melakukan
// read-modify-write SINKRON (tanpa await di tengah) persis seperti sifat atomik
// "INSERT ... ON DUPLICATE KEY UPDATE" pada implementasi Prisma.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createBruteForce } = require('../src/services/bruteForce');

// ── Store in-memory (implementasi antarmuka yang sama dengan bruteForceStore) ──
function createMemoryStore() {
  const attempts = [];
  const rate = new Map(); // key: `${ip}\u0000${identifier}`
  const blocked = new Map(); // ip -> { reason, at }
  const key = (ip, id) => `${ip}\u0000${id}`;

  return {
    attempts,
    rate,
    blocked,
    async recordAttempt({ ip, identifier, success, at }) {
      attempts.push({ ip, identifier, success, at });
    },
    async incrementFailure({ ip, identifier, now, windowStart }) {
      const k = key(ip, identifier);
      const row = rate.get(k);
      if (!row) {
        rate.set(k, { ip, identifier, failureCount: 1, windowStartAt: now, lastFailureAt: now });
      } else if (row.windowStartAt < windowStart) {
        row.failureCount = 1;
        row.windowStartAt = now;
        row.lastFailureAt = now;
      } else {
        row.failureCount += 1;
        row.lastFailureAt = now;
      }
    },
    async clearIdentifier({ ip, identifier }) {
      rate.delete(key(ip, identifier));
    },
    async countQualifyingIdentifiers({ ip, minFailures, windowStart }) {
      let count = 0;
      for (const row of rate.values()) {
        if (row.ip === ip && row.failureCount >= minFailures && row.windowStartAt >= windowStart) count++;
      }
      return count;
    },
    async block({ ip, reason, now }) {
      if (!blocked.has(ip)) blocked.set(ip, { reason, at: now });
    },
    async isBlocked(ip) {
      return blocked.has(ip);
    },
    async unblock(ip) {
      blocked.delete(ip);
      for (const k of [...rate.keys()]) {
        if (rate.get(k).ip === ip) rate.delete(k);
      }
    },
  };
}

const CONFIG = { enabled: true, distinctIdentifiers: 3, failuresPerIdentifier: 3, windowMs: 24 * 60 * 60 * 1000 };

async function failN(bf, ip, identifier, n) {
  let last;
  for (let i = 0; i < n; i++) last = await bf.recordFailure({ ip, identifier });
  return last;
}

test('IP diblokir setelah 3 identifier berbeda masing-masing gagal 3x', async () => {
  const store = createMemoryStore();
  const bf = createBruteForce({ store, config: CONFIG });
  const ip = '203.0.113.10';

  await failN(bf, ip, 'a@smt.com', 3);
  await failN(bf, ip, 'b@smt.com', 3);
  assert.equal(await bf.isIpBlocked(ip), false, 'belum boleh blokir di 2 identifier');

  // Identifier ketiga: belum blokir di gagal ke-2, baru blokir di gagal ke-3.
  await bf.recordFailure({ ip, identifier: 'c@smt.com' });
  await bf.recordFailure({ ip, identifier: 'c@smt.com' });
  assert.equal(await bf.isIpBlocked(ip), false, 'belum cukup 3x pada identifier ke-3');

  const res = await bf.recordFailure({ ip, identifier: 'c@smt.com' });
  assert.equal(res.blocked, true, 'gagal ke-3 identifier ke-3 harus memicu blokir');
  assert.equal(await bf.isIpBlocked(ip), true);
});

test('Tidak blokir bila identifier < 3 (meski gagal banyak)', async () => {
  const store = createMemoryStore();
  const bf = createBruteForce({ store, config: CONFIG });
  const ip = '203.0.113.11';
  await failN(bf, ip, 'a@smt.com', 10);
  await failN(bf, ip, 'b@smt.com', 10);
  assert.equal(await bf.isIpBlocked(ip), false);
});

test('Tidak blokir bila tiap identifier gagal < 3x (meski banyak identifier)', async () => {
  const store = createMemoryStore();
  const bf = createBruteForce({ store, config: CONFIG });
  const ip = '203.0.113.12';
  for (const id of ['a', 'b', 'c', 'd', 'e']) await failN(bf, ip, `${id}@smt.com`, 2);
  assert.equal(await bf.isIpBlocked(ip), false);
});

test('IP berbeda dihitung terpisah (tidak saling memblokir)', async () => {
  const store = createMemoryStore();
  const bf = createBruteForce({ store, config: CONFIG });
  const ipA = '203.0.113.20';
  const ipB = '203.0.113.21';
  await failN(bf, ipA, 'a@smt.com', 3);
  await failN(bf, ipA, 'b@smt.com', 3);
  await failN(bf, ipA, 'c@smt.com', 3);
  assert.equal(await bf.isIpBlocked(ipA), true);
  assert.equal(await bf.isIpBlocked(ipB), false, 'IP lain tidak boleh ikut terblokir');
});

test('Unblock: hapus blokir + reset rate_limits → IP bisa akses lagi & tidak langsung terblokir ulang', async () => {
  const store = createMemoryStore();
  const bf = createBruteForce({ store, config: CONFIG });
  const ip = '203.0.113.30';

  await failN(bf, ip, 'a@smt.com', 3);
  await failN(bf, ip, 'b@smt.com', 3);
  await failN(bf, ip, 'c@smt.com', 3);
  assert.equal(await bf.isIpBlocked(ip), true);

  await bf.unblockIp(ip);
  assert.equal(await bf.isIpBlocked(ip), false, 'setelah unblock IP harus bisa akses lagi');

  // Hitungan rate_limits untuk IP ini harus benar-benar kosong (direset).
  const sisa = [...store.rate.values()].filter((r) => r.ip === ip);
  assert.equal(sisa.length, 0, 'rate_limits milik IP harus direset saat unblock');

  // Satu kegagalan baru tidak boleh langsung memblokir ulang (karena hitungan sudah 0).
  const res = await bf.recordFailure({ ip, identifier: 'a@smt.com' });
  assert.equal(res.blocked, false);
  assert.equal(await bf.isIpBlocked(ip), false);
});

test('Login berhasil mereset deret kegagalan identifier tersebut', async () => {
  const store = createMemoryStore();
  const bf = createBruteForce({ store, config: CONFIG });
  const ip = '203.0.113.40';

  await failN(bf, ip, 'a@smt.com', 2);
  await bf.recordSuccess({ ip, identifier: 'a@smt.com' }); // reset identifier a
  await failN(bf, ip, 'b@smt.com', 3);
  await failN(bf, ip, 'c@smt.com', 3);
  // a hanya gagal 1x setelah reset → belum memenuhi syarat identifier ke-3.
  const res = await bf.recordFailure({ ip, identifier: 'a@smt.com' });
  assert.equal(res.blocked, false);
  assert.equal(await bf.isIpBlocked(ip), false);
});

test('Kegagalan di luar jendela waktu tidak ikut dihitung', async () => {
  const store = createMemoryStore();
  let clock = new Date('2026-01-01T00:00:00Z');
  const bf = createBruteForce({ store, config: CONFIG, now: () => new Date(clock) });
  const ip = '203.0.113.50';

  await failN(bf, ip, 'a@smt.com', 3);
  await failN(bf, ip, 'b@smt.com', 3);

  // Maju 2 hari (melewati jendela 1 hari) → a & b sudah kedaluwarsa.
  clock = new Date('2026-01-03T00:00:00Z');
  await failN(bf, ip, 'c@smt.com', 3);
  await failN(bf, ip, 'd@smt.com', 3);
  // Hanya c & d yang masih dalam jendela (2 identifier) → belum blokir.
  assert.equal(await bf.isIpBlocked(ip), false);
});

test('Ambang blokir bisa dikonfigurasi (distinct=2, failures=2)', async () => {
  const store = createMemoryStore();
  const bf = createBruteForce({
    store,
    config: { enabled: true, distinctIdentifiers: 2, failuresPerIdentifier: 2, windowMs: CONFIG.windowMs },
  });
  const ip = '203.0.113.60';
  await failN(bf, ip, 'a@smt.com', 2);
  assert.equal(await bf.isIpBlocked(ip), false);
  const res = await failN(bf, ip, 'b@smt.com', 2);
  assert.equal(res.blocked, true, 'dengan ambang 2x2 harus blokir lebih cepat');
});

test('Penghitungan akurat saat banyak kegagalan bersamaan (konkuren)', async () => {
  const store = createMemoryStore();
  const bf = createBruteForce({ store, config: CONFIG });
  const ip = '203.0.113.70';

  // 25 kegagalan paralel untuk identifier sama → hitungan harus tepat 25 (tidak ada lost update).
  await Promise.all(Array.from({ length: 25 }, () => bf.recordFailure({ ip, identifier: 'a@smt.com' })));
  const row = [...store.rate.values()].find((r) => r.ip === ip && r.identifier === 'a@smt.com');
  assert.equal(row.failureCount, 25);
});

test('Proteksi nonaktif (enabled=false) tidak pernah memblokir', async () => {
  const store = createMemoryStore();
  const bf = createBruteForce({
    store,
    config: { enabled: false, distinctIdentifiers: 3, failuresPerIdentifier: 3, windowMs: CONFIG.windowMs },
  });
  const ip = '203.0.113.80';
  for (const id of ['a', 'b', 'c', 'd']) await failN(bf, ip, `${id}@smt.com`, 5);
  assert.equal(await bf.isIpBlocked(ip), false);
});
