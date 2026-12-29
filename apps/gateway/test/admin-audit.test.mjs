import test from 'node:test';
import assert from 'node:assert/strict';
import { schema } from '../dist/db/client.js';
import { bearer, createAdmin, enrollFully, makeAdminApp, makeStaff, registerUser } from './admin-helpers.mjs';

const s = schema;
const get = (ctx, url, token) => ctx.app.inject({ url, headers: token ? bearer(token) : {} });

async function setup() {
  const ctx = await makeAdminApp({ RATE_LIMIT_PER_MINUTE: '1000' });
  await makeStaff(ctx, 'chu.app');
  const { accessToken: owner } = await enrollFully(ctx, 'chu.app');
  return { ctx, owner };
}

test('nhật ký: chỉ owner được xem', async () => {
  const { ctx } = await setup();
  try {
    const u = await registerUser(ctx, 'lan.anh');
    assert.equal((await get(ctx, '/admin/v1/audit')).statusCode, 401);
    assert.equal((await get(ctx, '/admin/v1/audit', u.appAccessToken)).statusCode, 401);
    for (const role of ['support', 'editor', 'reviewer']) {
      await createAdmin(ctx, `nv.${role}`, role);
      assert.equal((await get(ctx, '/admin/v1/audit', (await enrollFully(ctx, `nv.${role}`)).accessToken)).statusCode, 403, role);
    }
  } finally {
    await ctx.close();
  }
});

test('nhật ký: lọc theo loại thao tác, khoảng ngày UTC (gồm cả 2 đầu), phân trang và chặn tham số sai', async () => {
  const { ctx, owner } = await setup();
  try {
    const d = await ctx.db();
    await d.insert(s.adminAuditLog).values([
      { actorKind: 'cli', actorUserId: null, action: 'user.lock', targetType: 'user', targetId: '11111111-1111-4111-8111-111111111111', meta: {}, createdAt: new Date('2026-12-01T23:59:59.000Z') },
      { actorKind: 'cli', actorUserId: null, action: 'user.lock', targetType: 'user', targetId: '22222222-2222-4222-8222-222222222222', meta: {}, createdAt: new Date('2026-12-02T00:00:00.000Z') },
      { actorKind: 'cli', actorUserId: null, action: 'user.unlock', targetType: 'user', targetId: '22222222-2222-4222-8222-222222222222', meta: {}, createdAt: new Date('2026-12-02T12:00:00.000Z') },
      { actorKind: 'cli', actorUserId: null, action: 'user.lock', targetType: 'user', targetId: '33333333-3333-4333-8333-333333333333', meta: {}, createdAt: new Date('2026-12-03T23:59:59.999Z') },
      { actorKind: 'cli', actorUserId: null, action: 'user.lock', targetType: 'user', targetId: '44444444-4444-4444-8444-444444444444', meta: {}, createdAt: new Date('2026-12-04T00:00:00.000Z') }
    ]);

    const byAction = (await get(ctx, '/admin/v1/audit?action=user.unlock', owner)).json();
    assert.equal(byAction.items.length, 1);
    assert.equal(byAction.items[0].action, 'user.unlock');

    const byRange = (await get(ctx, '/admin/v1/audit?action=user.lock&from=2026-12-02&to=2026-12-03', owner)).json();
    assert.deepEqual(
      byRange.items.map((i) => i.targetId),
      ['33333333', '22222222']
    );

    const page1 = (await get(ctx, '/admin/v1/audit?action=user.lock&from=2026-12-02&to=2026-12-03&limit=1', owner)).json();
    assert.equal(page1.items.length, 1);
    assert.ok(page1.nextCursor);
    const page2 = (await get(ctx, `/admin/v1/audit?action=user.lock&from=2026-12-02&to=2026-12-03&limit=1&cursor=${page1.nextCursor}`, owner)).json();
    assert.deepEqual(
      [...page1.items, ...page2.items].map((i) => i.targetId),
      ['33333333', '22222222']
    );
    assert.equal(page2.nextCursor, null);

    // Chấp nhận thao tác cũ khi lọc
    assert.equal((await get(ctx, '/admin/v1/audit?action=content.audio_queue', owner)).statusCode, 200);

    // Tham số sai => 400
    assert.equal((await get(ctx, '/admin/v1/audit?action=khong.ton.tai', owner)).statusCode, 400);
    assert.equal((await get(ctx, '/admin/v1/audit?from=2026-02-30', owner)).statusCode, 400);
    assert.equal((await get(ctx, '/admin/v1/audit?from=02-12-2026', owner)).statusCode, 400);
    assert.equal((await get(ctx, '/admin/v1/audit?from=2026-12-05&to=2026-12-04', owner)).statusCode, 400);
    assert.equal((await get(ctx, '/admin/v1/audit?cursor=abc', owner)).statusCode, 400);
  } finally {
    await ctx.close();
  }
});
