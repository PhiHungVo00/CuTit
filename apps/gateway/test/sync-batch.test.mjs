import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { applyEvents, snapshot } from '../dist/services/learner/repo.js';
import { guest, makeApp, testDbProvider } from './helpers.mjs';

/**
 * S1.3 — đo tải 24/12/2026: mỗi sự kiện một giao dịch thì lô 200 sự kiện (máy vừa có mạng lại) mất hơn 60 giây khi DB ở
 * vùng khác (70 ms mỗi lượt). Cả lô phải đi trong một giao dịch, nhưng một sự kiện hỏng không được kéo mất các sự kiện khác.
 */
const dbp = testDbProvider();
let app, db;
before(async () => {
  app = await makeApp({ AUTH_RATE_LIMIT_PER_MINUTE: '100' }, { db: dbp });
  db = await dbp.get();
});
after(async () => {
  await app.close();
  await dbp.close();
});

const newUser = async () => (await guest(app)).body.userId;
const ev = (type, extra, at = '2026-12-20T08:00:00.000Z', clientEventId = randomUUID()) => ({ clientEventId, at, type, ...extra });
const xp = (amount, id) => ev('xp.add', { source: 'review', amount, day: '2026-12-20' }, undefined, id);

/** Đếm giao dịch mở qua db */
function counted() {
  const c = { n: 0 };
  c.db = new Proxy(db, {
    get(t, k) {
      if (k === 'transaction') return (...a) => (c.n++, t.transaction(...a));
      const v = Reflect.get(t, k, t);
      return typeof v === 'function' ? v.bind(t) : v;
    }
  });
  return c;
}

test('lô 200 sự kiện đi trong một giao dịch và cộng đủ', async () => {
  const u = await newUser();
  const c = counted();
  const events = Array.from({ length: 200 }, () => xp(1));
  const r = await applyEvents(c.db, u, events);
  assert.equal(c.n, 1);
  assert.equal(r.accepted.length, 200);
  assert.deepEqual((await snapshot(db, u)).xp, { total: 200, byDay: { '2026-12-20': 200 } });
});

test('một sự kiện hỏng: báo lỗi như trước, sự kiện đứng trước vẫn được lưu và gửi lại không cộng hai lần', async () => {
  const u = await newUser();
  const good = xp(7);
  const bad = /* tràn số nguyên */ ev('xp.add', { source: 'review', amount: 1e12, day: '2026-12-20' }, '2026-12-20T09:00:00.000Z');
  await assert.rejects(applyEvents(db, u, [good, bad]));
  assert.equal((await snapshot(db, u)).xp.total, 7);
  const r = await applyEvents(db, u, [good]);
  assert.deepEqual(r, { accepted: [], duplicates: [good.clientEventId] });
  assert.equal((await snapshot(db, u)).xp.total, 7);
});

test('cùng một mã xuất hiện hai lần trong lô chỉ tính một lần', async () => {
  const u = await newUser();
  const id = randomUUID();
  const r = await applyEvents(db, u, [xp(5, id), xp(5, id)]);
  assert.deepEqual(r, { accepted: [id], duplicates: [id] });
  assert.equal((await snapshot(db, u)).xp.total, 5);
});

test('giữ thứ tự thời gian trong lô: đồng ý, rút, rồi đồng ý lại', async () => {
  const u = await newUser();
  const t = (m) => `2026-12-20T08:0${m}:00.000Z`;
  await applyEvents(db, u, [
    ev('consent.grant', { key: 'voice', version: '4' }, t(3)),
    ev('consent.revoke', { key: 'voice' }, t(2)),
    ev('consent.grant', { key: 'voice', version: '3' }, t(1))
  ]);
  assert.deepEqual((await snapshot(db, u)).consents.map((c) => c.version), ['4']);
});

test('hai máy của cùng người gửi lô đan nhau cùng lúc: cộng đủ, không mất, không trùng', async () => {
  const u = await newUser();
  const a = Array.from({ length: 30 }, () => xp(1));
  const mix = [...a.slice(15), ...Array.from({ length: 15 }, () => xp(1))].reverse();
  await Promise.all([applyEvents(db, u, a), applyEvents(db, u, mix)]);
  assert.equal((await snapshot(db, u)).xp.total, 45);
});
