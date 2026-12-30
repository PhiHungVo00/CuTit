import test from 'node:test';
import assert from 'node:assert/strict';
import { schema } from '../dist/db/client.js';
import { bearer, enrollFully, makeAdminApp, makeStaff } from './admin-helpers.mjs';

const now = new Date('2026-12-29T17:00:00Z');
const dayMs = 86_400_000;

async function setup(t) {
  const ctx = await makeAdminApp({}, { startAt: now.getTime() });
  t.after(() => ctx.close());
  await makeStaff(ctx, 'metrics.owner');
  const { accessToken } = await enrollFully(ctx, 'metrics.owner');
  const metrics = async () => {
    const response = await ctx.app.inject({ url: '/admin/v1/metrics', headers: bearer(accessToken) });
    assert.equal(response.statusCode, 200, response.body);
    return response.json();
  };
  const d = await ctx.db();
  return { d, metrics };
}

test('metrics: 7 ngày tính đến hôm nay theo giờ Việt Nam và vẫn tính lượt giữ chuỗi', async (t) => {
  const { d, metrics } = await setup(t);
  const [today, firstDay, tooOld, tomorrow] = await d.insert(schema.users).values([{}, {}, {}, {}])
    .returning({ id: schema.users.id });
  await d.insert(schema.dailyActivity).values([
    { userId: today.id, day: '2026-12-30', seconds: 0, freezeUsed: true },
    { userId: today.id, day: '2026-12-29', seconds: 60 },
    { userId: firstDay.id, day: '2026-12-24', seconds: 60 },
    { userId: tooOld.id, day: '2026-12-23', seconds: 60 },
    { userId: tomorrow.id, day: '2026-12-31', seconds: 60 }
  ]);
  const { users } = await metrics();
  assert.equal(users.activeToday, 1);
  assert.equal(users.active7d, 2);
});

test('metrics: kênh app chỉ tính các phiên người học còn dùng được trong 30 ngày', async (t) => {
  const { d, metrics } = await setup(t);
  assert.deepEqual((await metrics()).appClients30d, []);
  const [active, locked, pending, deleted] = await d.insert(schema.users).values([
    {},
    { lockedAt: now, lockedReason: 'Tài khoản thử' },
    { deleteAt: new Date(now.getTime() + dayMs) },
    { deletedAt: now }
  ]).returning({ id: schema.users.id });
  const expiry = new Date(now.getTime() + dayMs);
  const rn = { createdAt: now, expiresAt: expiry, appChannel: 'rn', appBuild: 1000079 };
  await d.insert(schema.refreshTokens).values([
    { ...rn, userId: active.id, tokenHash: 'fixture-active' },
    { ...rn, userId: active.id, tokenHash: 'fixture-boundary', createdAt: new Date(now.getTime() - 30 * dayMs) },
    { ...rn, userId: active.id, tokenHash: 'fixture-too-old', createdAt: new Date(now.getTime() - 30 * dayMs - 1) },
    { ...rn, userId: active.id, tokenHash: 'fixture-revoked', revokedAt: now },
    { ...rn, userId: active.id, tokenHash: 'fixture-expired', expiresAt: now },
    { ...rn, userId: locked.id, tokenHash: 'fixture-locked' },
    { ...rn, userId: pending.id, tokenHash: 'fixture-pending' },
    { ...rn, userId: deleted.id, tokenHash: 'fixture-deleted' },
    { userId: active.id, tokenHash: 'fixture-unknown', createdAt: now, expiresAt: expiry }
  ]);
  assert.deepEqual((await metrics()).appClients30d, [
    { channel: 'rn', build: 1000079, sessions: 2 },
    { channel: 'unknown', build: null, sessions: 1 }
  ]);
});
