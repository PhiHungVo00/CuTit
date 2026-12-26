import test from 'node:test';
import assert from 'node:assert/strict';
import { schema } from '../dist/db/client.js';
import { bearer, createAdmin, enrollFully, makeAdminApp, makeStaff, registerUser } from './admin-helpers.mjs';

test('số liệu: chỉ chủ app; chỉ số đếm, không định danh người học', async () => {
  const ctx = await makeAdminApp({ RATE_LIMIT_PER_MINUTE: '1000' });
  try {
    await makeStaff(ctx, 'chu.app');
    const { accessToken: owner } = await enrollFully(ctx, 'chu.app');
    const u = await registerUser(ctx, 'lan.anh');
    const get = (token) => ctx.app.inject({ url: '/admin/v1/metrics', headers: token ? bearer(token) : {} });

    assert.equal((await get()).statusCode, 401);
    assert.equal((await get(u.appAccessToken)).statusCode, 401);
    for (const role of ['editor', 'reviewer', 'support']) {
      await createAdmin(ctx, `nv.${role}`, role);
      assert.equal((await get((await enrollFully(ctx, `nv.${role}`)).accessToken)).statusCode, 403, role);
    }

    const d = await ctx.db();
    await d.insert(schema.chatRestrictions).values({ userId: u.userId, reason: 'thử', createdAt: new Date() });
    const r = await get(owner);
    assert.equal(r.statusCode, 200);
    const body = r.json();
    assert.equal(body.users.total, 1);
    assert.equal(body.social.activeRestrictions, 1);
    assert.equal(r.body.includes(u.userId), false);
    assert.equal(r.body.includes('lan.anh'), false);
  } finally {
    await ctx.close();
  }
});
