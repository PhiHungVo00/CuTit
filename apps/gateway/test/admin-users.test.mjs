import test from 'node:test';
import assert from 'node:assert/strict';
import { desc, eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { chatEligibility, freshChatEligibility } from '../dist/services/social/eligibility.js';
import { bearer, codeFor, createAdmin, enrollFully, makeAdminApp, makeStaff, post, registerUser } from './admin-helpers.mjs';

const s = schema;
const get = (ctx, url, token) => ctx.app.inject({ url, headers: token ? bearer(token) : {} });
const send = (ctx, url, token, payload) => ctx.app.inject({ method: 'POST', url, headers: bearer(token), payload });
const guestOf = async (ctx) => (await post(ctx, '/v1/auth/guest', {})).json();

test('chủ app tạo tài khoản và xóa qua luồng xóa cứng chung với mã TOTP mới', async () => {
  const ctx = await makeAdminApp({ RATE_LIMIT_PER_MINUTE: '1000' });
  try {
    await makeStaff(ctx, 'chu.app');
    const owner = await enrollFully(ctx, 'chu.app');
    await createAdmin(ctx, 'nv.hotro', 'support');
    const support = await enrollFully(ctx, 'nv.hotro');
    const login = { username: 'nguoi.hoc', password: 'mat-khau-thu-42' };
    const users = '/admin/v1/users';
    assert.equal((await send(ctx, users, support.accessToken, login)).statusCode, 403);
    assert.equal((await send(ctx, users, owner.accessToken, { ...login, password: '12345678' })).statusCode, 400);
    const created = await send(ctx, users, owner.accessToken, login);
    assert.equal(created.statusCode, 201, created.body);
    assert.equal(created.headers['cache-control'], 'no-store');
    const { id, backupCode } = created.json();
    assert.deepEqual(Object.keys(created.json()).sort(), ['backupCode', 'id']);
    assert.equal((await send(ctx, users, owner.accessToken, login)).statusCode, 409);

    const signed = await post(ctx, '/v1/auth/login', login);
    assert.equal(signed.statusCode, 200, signed.body);
    const token = signed.json().accessToken;
    const d = await ctx.db();
    await d.insert(s.socialProfiles).values({ userId: id, displayName: 'Tên riêng', handle: 'ten.rieng' });
    await get(ctx, `${users}/${id}`, owner.accessToken);
    const createdAudit = (await get(ctx, '/admin/v1/audit', owner.accessToken)).json().items.find((row) => row.action === 'user.create');
    assert.equal(createdAudit.targetId, id.slice(0, 8));
    assert.equal(createdAudit.targetName, null);
    const del = (token, payload) => ctx.app.inject({ method: 'DELETE', url: `${users}/${id}`, headers: bearer(token), payload });
    assert.equal((await del(support.accessToken, { code: '123456' })).statusCode, 403);
    assert.equal((await del(owner.accessToken, {})).statusCode, 400);
    const used = codeFor(owner.secret, ctx.state.now);
    assert.equal((await del(owner.accessToken, { code: used })).json().error, 'totp_invalid');
    assert.equal((await get(ctx, '/v1/preferences', token)).statusCode, 200);

    ctx.advance(31_000);
    const fresh = codeFor(owner.secret, ctx.state.now);
    const removed = await del(owner.accessToken, { code: fresh });
    assert.equal(removed.statusCode, 204, removed.body);
    assert.equal((await del(owner.accessToken, { code: fresh })).json().error, 'totp_invalid');
    assert.notEqual((await get(ctx, '/v1/preferences', token)).statusCode, 200);
    assert.equal((await post(ctx, '/v1/auth/login', login)).statusCode, 401);
    assert.equal((await send(ctx, users, owner.accessToken, login)).statusCode, 409, 'tên đã xóa vẫn được giữ chỗ');
    assert.equal((await d.select().from(s.users).where(eq(s.users.id, id))).length, 0);
    assert.equal((await d.select().from(s.socialProfiles).where(eq(s.socialProfiles.userId, id))).length, 0);
    for (const action of ['user.create', 'user.delete']) {
      const entries = await d.select().from(s.adminAuditLog).where(eq(s.adminAuditLog.action, action));
      assert.equal(entries.length, 1);
      assert.equal(entries[0].targetId, id);
      assert.deepEqual(entries[0].meta, {});
      for (const value of [login.username, login.password, backupCode, fresh, 'Tên riêng']) {
        assert.ok(!JSON.stringify(entries).includes(value));
      }
    }
  } finally {
    await ctx.close();
  }
});

test('xóa người học rollback khi phiên owner bị thu hồi sau bước xác nhận TOTP', async () => {
  const ctx = await makeAdminApp();
  try {
    await makeStaff(ctx, 'chu.app');
    const owner = await enrollFully(ctx, 'chu.app');
    const guest = await guestOf(ctx);
    const d = await ctx.db();
    ctx.app.calls.leaveAll = async () => {
      await d.update(s.adminSessions).set({ revokedAt: ctx.clock() });
    };
    ctx.advance(31_000);
    const result = await ctx.app.inject({
      method: 'DELETE', url: `/admin/v1/users/${guest.userId}`,
      headers: bearer(owner.accessToken), payload: { code: codeFor(owner.secret, ctx.state.now) }
    });
    assert.equal(result.statusCode, 401, result.body);
    assert.equal(result.json().error, 'session_expired');
    assert.equal((await d.select().from(s.users).where(eq(s.users.id, guest.userId))).length, 1);
    assert.equal((await d.select().from(s.adminAuditLog).where(eq(s.adminAuditLog.action, 'user.delete'))).length, 0);
  } finally {
    await ctx.close();
  }
});

async function setup(env = {}) {
  const ctx = await makeAdminApp({ RATE_LIMIT_PER_MINUTE: '1000', ...env });
  await makeStaff(ctx, 'chu.app');
  const { accessToken: owner } = await enrollFully(ctx, 'chu.app');
  return { ctx, owner };
}

test('phân quyền: biên tập, duyệt 403; token người học và không token 401', async () => {
  const { ctx } = await setup();
  try {
    const u = await registerUser(ctx, 'lan.anh');
    const calls = [
      ['GET', '/admin/v1/users'],
      ['GET', `/admin/v1/users/${u.userId}`],
      ['POST', `/admin/v1/users/${u.userId}/lock`, { reason: 'thử quyền' }],
      ['POST', `/admin/v1/users/${u.userId}/unlock`],
      ['GET', `/admin/v1/users/${u.userId}/avatar/url`],
      ['POST', `/admin/v1/users/${u.userId}/avatar/remove`],
      ['POST', `/admin/v1/users/${u.userId}/name/reset`],
      ['POST', `/admin/v1/users/${u.userId}/profile-notice`, { target: 'name', reason: 'other' }]
    ];
    const tokens = [[undefined, 401], [u.appAccessToken, 401]];
    for (const role of ['editor', 'reviewer']) {
      await createAdmin(ctx, `nv.${role}`, role);
      tokens.push([(await enrollFully(ctx, `nv.${role}`)).accessToken, 403]);
    }
    for (const [token, code] of tokens)
      for (const [method, url, payload] of calls) {
        const r = await ctx.app.inject({ method, url, payload, headers: token ? bearer(token) : {} });
        assert.equal(r.statusCode, code, `${method} ${url}`);
      }
    const [row] = await (await ctx.db()).select().from(s.users).where(eq(s.users.id, u.userId));
    assert.equal(row.lockedAt, null);
  } finally {
    await ctx.close();
  }
});

test('vai trò Hỗ trợ: xem tài khoản và xử lý góp ý; không khóa, không báo cáo chat, không nhật ký', async () => {
  const { ctx } = await setup({ ADMIN_BLOB_URL_SECRET: 'k'.repeat(40) });
  try {
    const u = await registerUser(ctx, 'lan.anh');
    const d = await ctx.db();
    const [fb] = await d
      .insert(s.feedbackReports)
      .values({ userId: u.userId, kind: 'bug', body: 'Bấm nút không chạy', context: { appVersion: '1', build: '1', platform: 'web', osVersion: 'x', locale: 'vi', route: '/', recentRoutes: [] } })
      .returning();
    await createAdmin(ctx, 'nv.hotro', 'support');
    const { accessToken: support } = await enrollFully(ctx, 'nv.hotro');

    assert.deepEqual((await get(ctx, '/admin/v1/users', support)).json().items.map((i) => i.id), [u.userId]);
    assert.equal((await get(ctx, `/admin/v1/users/${u.userId}`, support)).statusCode, 200);
    const [seen] = await d.select().from(s.adminAuditLog).where(eq(s.adminAuditLog.action, 'user.view'));
    assert.equal(seen.targetId, u.userId, 'Hỗ trợ xem tài khoản cũng có nhật ký');

    assert.deepEqual((await get(ctx, '/admin/v1/queue', support)).json().items.map((i) => i.id), [fb.id]);
    assert.equal((await get(ctx, `/admin/v1/feedback/${fb.id}`, support)).statusCode, 200);
    const done = await send(ctx, `/admin/v1/feedback/${fb.id}/status`, support, { status: 'done', message: 'Đã sửa, cảm ơn bạn' });
    assert.equal(done.statusCode, 200, done.body);
    assert.equal(done.json().status, 'done');
    // Qua được cửa quyền: tệp không có thật nên 404, không phải 403
    assert.equal((await get(ctx, `/admin/v1/feedback/${fb.id}/files/${crypto.randomUUID()}/url`, support)).statusCode, 404);

    assert.equal((await get(ctx, '/admin/v1/queue?type=chat_report', support)).statusCode, 403);
    assert.equal((await get(ctx, '/admin/v1/audit', support)).statusCode, 403);
    assert.equal((await send(ctx, `/admin/v1/users/${u.userId}/lock`, support, { reason: 'thử quyền' })).statusCode, 403);
    assert.equal((await send(ctx, `/admin/v1/users/${u.userId}/unlock`, support)).statusCode, 403);
    const [row] = await d.select().from(s.users).where(eq(s.users.id, u.userId));
    assert.equal(row.lockedAt, null);
  } finally {
    await ctx.close();
  }
});

test('tìm: theo tên, mã, email đúng cả địa chỉ; ký tự đại diện là chữ thường; lọc và phân trang không sót không trùng', async () => {
  const { ctx, owner } = await setup();
  try {
    const d = await ctx.db();
    const lan = await registerUser(ctx, 'lan_anh');
    const minh = await registerUser(ctx, 'lanxanh');
    await d.insert(s.socialProfiles).values({ userId: minh.userId, displayName: 'Minh Đẹp', handle: 'minh.dep' });
    await d.insert(s.identities).values({ userId: lan.userId, provider: 'email', subject: 'lan@vi.du', display: 'l***@vi.du' });
    const g = await guestOf(ctx);
    const find = async (qs) => {
      const r = await get(ctx, `/admin/v1/users?${new URLSearchParams(qs)}`, owner);
      assert.equal(r.statusCode, 200, r.body);
      return r.json();
    };
    const ids = async (qs) => (await find(qs)).items.map((i) => i.id);
    assert.deepEqual(await ids({ q: 'LAN_' }), [lan.userId], '_ không phải ký tự đại diện');
    assert.deepEqual(await ids({ q: '%%' }), []);
    assert.deepEqual(await ids({ q: 'minh đẹp' }), [minh.userId]);
    assert.deepEqual(await ids({ q: 'minh.d' }), [minh.userId]);
    assert.deepEqual(await ids({ q: g.userId.slice(0, 8) }), [g.userId]);
    assert.deepEqual(await ids({ q: 'lan@vi.du' }), [lan.userId]);
    assert.deepEqual(await ids({ q: 'an@vi.du' }), [], 'email phải gõ đủ, không dò được từng phần');
    assert.deepEqual(await ids({ kind: 'guest' }), [g.userId]);

    const all = await find({});
    assert.equal(all.items.length, 3);
    assert.ok(!JSON.stringify(all).includes('@vi.du'), 'danh sách không có email');
    const seen = [];
    let cursor;
    do {
      const p = await find({ limit: '1', ...(cursor ? { cursor } : {}) });
      seen.push(...p.items.map((i) => i.id));
      cursor = p.nextCursor;
    } while (cursor);
    assert.deepEqual(seen, all.items.map((i) => i.id));

    assert.equal((await get(ctx, '/admin/v1/users?q=a', owner)).statusCode, 400);
    assert.equal((await get(ctx, '/admin/v1/users?cursor=bay', owner)).statusCode, 400);
  } finally {
    await ctx.close();
  }
});

test('chi tiết: đủ số đếm, email chỉ ở dạng che, có ghi nhật ký; id lạ 404 và không ghi', async () => {
  const { ctx, owner } = await setup();
  try {
    const d = await ctx.db();
    const u = await registerUser(ctx, 'lan.anh');
    await d.insert(s.identities).values({ userId: u.userId, provider: 'email', subject: 'lan@vi.du', display: 'l***@vi.du' });
    await d.insert(s.xpEvents).values([10, 15].map((amount) => ({ userId: u.userId, clientEventId: crypto.randomUUID(), source: 'x', amount, day: '2026-12-20' })));
    const r = await get(ctx, `/admin/v1/users/${u.userId}`, owner);
    assert.equal(r.statusCode, 200, r.body);
    const body = r.json();
    assert.equal(body.username, 'lan.anh');
    assert.equal(body.status, 'active');
    assert.equal(body.xp, 25);
    assert.equal(body.activeSessions, 1);
    assert.ok(body.lastActiveAt);
    assert.ok(!r.body.includes('lan@vi.du') && r.body.includes('l***@vi.du'));
    assert.equal((await get(ctx, `/admin/v1/users/${crypto.randomUUID()}`, owner)).statusCode, 404);
    const logs = (await d.select().from(s.adminAuditLog)).filter((l) => l.action === 'user.view');
    assert.deepEqual(logs.map((l) => l.targetId), [u.userId]);
  } finally {
    await ctx.close();
  }
});

test('khóa có hiệu lực ngay, vẫn cho tải và xóa dữ liệu của mình; mở khóa dùng tiếp phiên cũ', async () => {
  const { ctx, owner } = await setup();
  try {
    const d = await ctx.db();
    const g = await guestOf(ctx);
    const me = bearer(g.accessToken);
    const prefs = () => ctx.app.inject({ url: '/v1/preferences', headers: me });
    assert.equal((await prefs()).statusCode, 200); // đã vào bộ nhớ "tài khoản còn dùng được"
    await d.insert(s.pushTokens).values({ userId: g.userId, token: 'token-day-0123456789abc', platform: 'android' });

    assert.equal((await send(ctx, `/admin/v1/users/${g.userId}/lock`, owner, { reason: ' x ' })).statusCode, 400, 'phải có lý do');
    const locked = await send(ctx, `/admin/v1/users/${g.userId}/lock`, owner, { reason: 'Quấy rối người khác' });
    assert.equal(locked.statusCode, 200, locked.body);
    assert.equal(locked.json().status, 'locked');
    assert.equal(locked.json().lock.reason, 'Quấy rối người khác');

    const blocked = await prefs();
    assert.equal(blocked.statusCode, 403);
    assert.equal(blocked.json().error, 'account_locked');
    assert.deepEqual(await freshChatEligibility(d, g.userId, ctx.clock()).then((e) => e.ok), false);
    assert.equal((await d.select().from(s.pushTokens)).length, 0);
    // Phiên không bị hủy: máy của khách không rơi vào "tạo khách mới", và người bị khóa còn thực hiện được quyền của mình
    const rotated = await post(ctx, '/v1/auth/refresh', { refreshToken: g.refreshToken });
    assert.equal(rotated.statusCode, 200);
    const fresh = bearer(rotated.json().accessToken);
    assert.equal((await ctx.app.inject({ url: '/v1/me/export', headers: fresh })).statusCode, 200);

    // Khóa lần hai: giữ lần đầu, không thêm nhật ký
    const again = await send(ctx, `/admin/v1/users/${g.userId}/lock`, owner, { reason: 'lý do khác' });
    assert.equal(again.json().lock.reason, 'Quấy rối người khác');
    assert.equal((await get(ctx, '/admin/v1/users?status=locked', owner)).json().items.length, 1);

    const open = await send(ctx, `/admin/v1/users/${g.userId}/unlock`, owner);
    assert.equal(open.json().status, 'active');
    assert.equal(open.json().lock, null);
    assert.equal((await ctx.app.inject({ url: '/v1/preferences', headers: fresh })).statusCode, 200);

    const logs = await d.select().from(s.adminAuditLog).orderBy(desc(s.adminAuditLog.id));
    assert.deepEqual(logs.filter((l) => l.action.startsWith('user.')).map((l) => l.action), ['user.unlock', 'user.lock']);
    assert.ok(!JSON.stringify(logs).includes('Quấy rối'), 'lý do không nằm trong nhật ký giữ 2 năm');
    // trang nhật ký đọc được hành động mới
    assert.equal((await get(ctx, '/admin/v1/audit', owner)).statusCode, 200);

    await send(ctx, `/admin/v1/users/${g.userId}/lock`, owner, { reason: 'khóa lại' });
    assert.equal((await ctx.app.inject({ method: 'DELETE', url: '/v1/me', headers: fresh, payload: { mode: 'now' } })).statusCode, 200);
    assert.equal((await d.select().from(s.users).where(eq(s.users.id, g.userId))).length, 0);
  } finally {
    await ctx.close();
  }
});

test('lọc đang bị khóa chat và chi tiết trả hạn khóa + lý do (bỏ qua khóa hết hạn hoặc đã gỡ)', async () => {
  const { ctx, owner } = await setup();
  try {
    const d = await ctx.db();
    const now = ctx.clock();
    const uPerm = await registerUser(ctx, 'bi.vinhvien');
    const uTimed = await registerUser(ctx, 'bi.cohan');
    const uOld = await registerUser(ctx, 'het.han');
    const until = new Date(now.getTime() + 3 * 24 * 60 * 60_000);
    const expired = new Date(now.getTime() - 60_000);

    await d.insert(s.chatRestrictions).values([
      { userId: uPerm.userId, reason: 'Khóa tạm trước', until, createdAt: new Date(now.getTime() - 10_000) },
      { userId: uPerm.userId, reason: 'Vi phạm nghiêm trọng', until: null, createdAt: now },
      { userId: uTimed.userId, reason: 'Spam nhóm', until, createdAt: now },
      { userId: uOld.userId, reason: 'Hết hạn rồi', until: expired, createdAt: new Date(now.getTime() - 100_000) },
      { userId: uOld.userId, reason: 'Đã gỡ', until: null, createdAt: now, liftedAt: now }
    ]);

    const restricted = await get(ctx, '/admin/v1/users?chatRestricted=true', owner);
    assert.equal(restricted.statusCode, 200, restricted.body);
    assert.deepEqual(
      restricted.json().items.map((i) => i.id).sort(),
      [uPerm.userId, uTimed.userId].sort()
    );
    assert.ok(restricted.json().items.every((i) => i.chatRestricted === true));

    const unrestricted = await get(ctx, '/admin/v1/users?chatRestricted=false', owner);
    assert.equal(unrestricted.statusCode, 200, unrestricted.body);
    assert.deepEqual(unrestricted.json().items.map((i) => i.id), [uOld.userId]);
    assert.equal(unrestricted.json().items[0].chatRestricted, false);

    assert.equal((await get(ctx, '/admin/v1/users?chatRestricted=maybe', owner)).statusCode, 400);

    const permDetail = (await get(ctx, `/admin/v1/users/${uPerm.userId}`, owner)).json();
    assert.equal(permDetail.chatRestricted, true);
    assert.equal(permDetail.chatRestriction.until, null);
    assert.equal(permDetail.chatRestriction.reason, 'Vi phạm nghiêm trọng');

    const timedDetail = (await get(ctx, `/admin/v1/users/${uTimed.userId}`, owner)).json();
    assert.equal(timedDetail.chatRestricted, true);
    assert.equal(timedDetail.chatRestriction.until, until.toISOString());
    assert.equal(timedDetail.chatRestriction.reason, 'Spam nhóm');

    const oldDetail = (await get(ctx, `/admin/v1/users/${uOld.userId}`, owner)).json();
    assert.equal(oldDetail.chatRestricted, false);
    assert.equal(oldDetail.chatRestriction, null);
  } finally {
    await ctx.close();
  }
});

const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBP'), Buffer.alloc(300, 1)]);

test('ảnh đại diện: chỉ owner xem và gỡ, có nhật ký; người học tải ảnh khác lên được; gỡ lần nữa không ghi thêm', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'cutit-admin-avatar-'));
  const { ctx, owner } = await setup({ ADMIN_BLOB_URL_SECRET: 'k'.repeat(40), BLOB_DIR: dir });
  try {
    const d = await ctx.db();
    const u = await registerUser(ctx, 'lan.anh');
    const base = `/admin/v1/users/${u.userId}`;
    const upload = () => ctx.app.inject({ method: 'PUT', url: '/v1/me/avatar', headers: bearer(u.appAccessToken), payload: { image: WEBP.toString('base64') } });
    assert.equal((await get(ctx, base, owner)).json().hasAvatar, false);
    assert.equal((await get(ctx, `${base}/avatar/url`, owner)).statusCode, 404, 'chưa có ảnh');
    assert.equal((await upload()).statusCode, 204);
    assert.equal((await get(ctx, base, owner)).json().hasAvatar, true);

    await createAdmin(ctx, 'nv.hotro', 'support');
    const { accessToken: support } = await enrollFully(ctx, 'nv.hotro');
    assert.equal((await get(ctx, `${base}/avatar/url`, support)).statusCode, 403);
    assert.equal((await send(ctx, `${base}/avatar/remove`, support)).statusCode, 403);
    assert.equal((await send(ctx, `${base}/name/reset`, support)).statusCode, 403);

    const signed = await get(ctx, `${base}/avatar/url`, owner);
    assert.equal(signed.statusCode, 200, signed.body);
    const link = new URL(signed.json().url);
    const img = await ctx.app.inject({ url: link.pathname + link.search });
    assert.equal(img.statusCode, 200);
    assert.equal(img.headers['content-type'], 'image/webp');
    assert.equal(img.headers['x-content-type-options'], 'nosniff');
    assert.equal(img.headers['cache-control'], 'no-store');
    assert.deepEqual(img.rawPayload, WEBP);

    const removed = await send(ctx, `${base}/avatar/remove`, owner);
    assert.equal(removed.statusCode, 200, removed.body);
    assert.equal(removed.json().hasAvatar, false);
    assert.equal((await ctx.app.inject({ url: '/v1/me/avatar', headers: bearer(u.appAccessToken) })).statusCode, 404);
    assert.equal((await ctx.app.inject({ url: link.pathname + link.search })).statusCode, 404, 'địa chỉ đã cấp cũng hết ảnh');
    assert.equal((await send(ctx, `${base}/avatar/remove`, owner)).statusCode, 200);
    assert.equal((await send(ctx, `/admin/v1/users/${crypto.randomUUID()}/avatar/remove`, owner)).statusCode, 404);
    assert.equal((await upload()).statusCode, 204, 'người học vẫn đổi ảnh khác được');

    const logs = (await d.select().from(s.adminAuditLog)).filter((l) => l.action.startsWith('user.avatar_'));
    assert.deepEqual(logs.map((l) => [l.action, l.targetId]).sort(), [['user.avatar_remove', u.userId], ['user.avatar_view', u.userId]]);
  } finally {
    await ctx.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('đặt lại tên hiển thị: về tên bạn bè, chưa có thì về "Người học"; người học đổi lại được; id lạ 404', async () => {
  const { ctx, owner } = await setup();
  try {
    const d = await ctx.db();
    const u = await registerUser(ctx, 'lan.anh');
    const reset = () => send(ctx, `/admin/v1/users/${u.userId}/name/reset`, owner);
    const rename = (displayName) => ctx.app.inject({ method: 'PUT', url: '/v1/friends/profile', headers: bearer(u.appAccessToken), payload: { displayName } });
    assert.equal((await rename('Tên không hay')).statusCode, 200);
    assert.equal((await reset()).json().displayName, 'Người học');
    await reset();
    assert.equal((await rename('Tên không hay')).statusCode, 200);
    await d.update(s.socialProfiles).set({ handle: 'lananh' }).where(eq(s.socialProfiles.userId, u.userId));
    assert.equal((await reset()).json().displayName, 'lananh');
    assert.equal((await send(ctx, `/admin/v1/users/${crypto.randomUUID()}/name/reset`, owner)).statusCode, 404);
    const logs = (await d.select().from(s.adminAuditLog)).filter((l) => l.action === 'user.name_reset');
    assert.equal(logs.length, 2, 'lần không đổi gì không ghi nhật ký');
    assert.ok(!JSON.stringify(logs).includes('Tên không hay'), 'nhật ký không chép tên cũ');
  } finally {
    await ctx.close();
  }
});

test('chỉ owner đặt lại tên bạn bè, ghi đúng một nhật ký và cho người học đặt tên mới', async () => {
  const { ctx, owner } = await setup({ CHAT_ENABLED: 'true' });
  try {
    const d = await ctx.db();
    const u = await registerUser(ctx, 'lan.anh');
    const setHandle = (handle) => ctx.app.inject({
      method: 'PUT', url: '/v1/chat/handle', headers: bearer(u.appAccessToken), payload: { handle }
    });
    const url = `/admin/v1/users/${u.userId}/handle/reset`;
    const named = await ctx.app.inject({
      method: 'PUT', url: '/v1/friends/profile', headers: bearer(u.appAccessToken), payload: { displayName: 'Lan Anh' }
    });
    assert.equal(named.statusCode, 200, named.body);
    assert.equal((await setHandle('tenvicu')).statusCode, 200);
    assert.deepEqual(await chatEligibility(d, u.userId, ctx.clock()), { ok: true });
    await createAdmin(ctx, 'nv.hotro', 'support');
    const { accessToken: support } = await enrollFully(ctx, 'nv.hotro');
    assert.equal((await send(ctx, url, support)).statusCode, 403);
    assert.equal((await send(ctx, url, u.appAccessToken)).statusCode, 401);
    const reset = await send(ctx, url, owner);
    assert.equal(reset.statusCode, 200, reset.body);
    assert.equal(reset.json().handle, null);
    assert.equal(reset.json().displayName, 'Lan Anh');
    assert.deepEqual(await chatEligibility(d, u.userId, ctx.clock()), { ok: false, reason: 'no_handle' });
    assert.equal((await send(ctx, url, owner)).statusCode, 200);
    assert.equal((await send(ctx, `/admin/v1/users/${crypto.randomUUID()}/handle/reset`, owner)).statusCode, 404);
    const reuse = await setHandle('tenvicu');
    assert.equal(reuse.statusCode, 409, reuse.body);
    assert.equal(reuse.json().error, 'handle_taken');
    const [reserved] = await d.select().from(s.reservedUsernames).where(eq(s.reservedUsernames.username, 'tenvicu'));
    assert.ok(reserved && reserved.until > ctx.clock());
    assert.equal((await setHandle('tenmoi')).statusCode, 200);
    const logs = await d.select().from(s.adminAuditLog).where(eq(s.adminAuditLog.action, 'user.handle_reset'));
    assert.deepEqual(logs.map((log) => log.targetId), [u.userId]);
    assert.doesNotMatch(JSON.stringify(logs), /tenvicu/);
  } finally {
    await ctx.close();
  }
});

test('app đang dùng: ghi lúc cấp và làm mới phiên; hiện ở chi tiết và số liệu; header lạ hoặc quá lớn không làm hỏng đăng nhập', async () => {
  const { ctx, owner } = await setup();
  try {
    const app = (channel, build) => ({ headers: { 'x-app-channel': channel, 'x-app-build': build } });
    const metrics = async () => (await get(ctx, '/admin/v1/metrics', owner)).json().appClients30d;
    const byName = (rows) => rows.map((r) => [r.channel, r.build, r.sessions]).sort();

    const first = (await post(ctx, '/v1/auth/guest', {}, app('apk', '1000078'))).json();
    assert.deepEqual((await metrics()), [{ channel: 'apk', build: 1000078, sessions: 1 }]);
    // Cùng một phiên, máy vừa chuyển sang app mới: chỉ còn tính bản mới
    const next = await post(ctx, '/v1/auth/refresh', { refreshToken: first.refreshToken }, app('rn', '2000001'));
    assert.equal(next.statusCode, 200, next.body);
    const body = (await get(ctx, `/admin/v1/users/${first.userId}`, owner)).json();
    assert.deepEqual(body.apps.map((a) => [a.channel, a.build]), [['rn', 2000001]]);
    assert.ok(body.apps[0].lastUsedAt);

    for (const extra of [{}, app('khac', '1'), app('web', 'abc'), app('web', '9999999999')])
      assert.equal((await post(ctx, '/v1/auth/guest', {}, extra)).statusCode, 200);
    assert.equal((await post(ctx, '/v1/auth/guest', {}, app('rn', '2000001'))).statusCode, 200);
    assert.deepEqual(byName(await metrics()), [['rn', 2000001, 2], ['unknown', null, 4]]);

    ctx.advance(31 * 86_400_000);
    const { accessToken: later } = await enrollFully(ctx, (await createAdmin(ctx, 'chu.hai')).username);
    assert.deepEqual((await get(ctx, '/admin/v1/metrics', later)).json().appClients30d, [], 'quá 30 ngày không dùng thì không tính');
  } finally {
    await ctx.close();
  }
});

test('nhắc đổi ảnh, tên: người học thấy và tự đổi, không bị chặn; quản trị thấy chưa xem, đã xem, đã đổi; gỡ thì được báo', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'cutit-notice-'));
  const { ctx, owner } = await setup({ ADMIN_BLOB_URL_SECRET: 'k'.repeat(40), BLOB_DIR: dir });
  try {
    const d = await ctx.db();
    const u = await registerUser(ctx, 'lan.anh');
    const other = await registerUser(ctx, 'binh.minh');
    const base = `/admin/v1/users/${u.userId}`;
    const mine = async (who = u) => (await get(ctx, '/v1/me/profile-notices', who.appAccessToken)).json().items;
    const unread = async () => (await get(ctx, '/v1/feedback/mine/unread-count', u.appAccessToken)).json();
    const seen = async () => (await get(ctx, base, owner)).json().profileNotices;
    const rename = (displayName) => ctx.app.inject({ method: 'PUT', url: '/v1/friends/profile', headers: bearer(u.appAccessToken), payload: { displayName } });
    const upload = () => ctx.app.inject({ method: 'PUT', url: '/v1/me/avatar', headers: bearer(u.appAccessToken), payload: { image: WEBP.toString('base64') } });
    const dismiss = (who, id) => send(ctx, `/v1/me/profile-notices/${id}/dismiss`, who.appAccessToken);
    assert.equal((await rename('Tên cũ')).statusCode, 200);
    assert.equal((await upload()).statusCode, 204);
    assert.deepEqual(await seen(), []);
    assert.deepEqual(await unread(), { count: 0, profile: 0 });

    // nhắc đổi tên: tên cũ vẫn dùng được, chỉ tự đổi mới hết lời nhắc
    const asked = await send(ctx, `${base}/profile-notice`, owner, { target: 'name', reason: 'impersonation' });
    assert.equal(asked.statusCode, 200, asked.body);
    assert.equal(asked.json().displayName, 'Tên cũ');
    assert.deepEqual((await mine()).map((n) => [n.target, n.kind, n.reason]), [['name', 'change', 'impersonation']]);
    assert.deepEqual(await mine(other), [], 'người khác không thấy');
    assert.deepEqual(await unread(), { count: 0, profile: 1 });
    assert.equal((await rename('Tên cũ')).statusCode, 200);
    assert.equal((await mine()).length, 1, 'lưu lại đúng tên cũ thì chưa tính là đổi');
    const [first] = await mine();
    assert.equal((await dismiss(other, first.id)).statusCode, 404);
    assert.equal((await dismiss(u, first.id)).statusCode, 204);
    assert.equal((await dismiss(u, first.id)).statusCode, 204, 'bấm hai lần không lỗi');
    assert.deepEqual(await mine(), []);
    let [n] = await seen();
    assert.ok(n.seenAt && !n.doneAt);
    assert.equal((await rename('Tên mới')).statusCode, 200);
    [n] = await seen();
    assert.ok(n.doneAt, 'người học đã đổi');

    // nhắc lại thì thay lời nhắc cũ
    await send(ctx, `${base}/profile-notice`, owner, { target: 'name', reason: 'other' });
    assert.equal((await seen()).length, 1);
    assert.equal((await mine()).length, 1);

    // gỡ: người học được báo, đổi ảnh khác là xong
    await send(ctx, `${base}/profile-notice`, owner, { target: 'avatar', reason: 'offensive' });
    assert.equal((await send(ctx, `${base}/avatar/remove`, owner, { reason: 'offensive' })).statusCode, 200);
    assert.equal((await send(ctx, `${base}/name/reset`, owner)).statusCode, 200, 'không gửi lý do vẫn chạy');
    assert.deepEqual((await mine()).map((x) => [x.target, x.kind, x.reason]).sort(), [['avatar', 'removed', 'offensive'], ['name', 'removed', 'other']]);
    assert.equal((await upload()).statusCode, 204);
    assert.deepEqual((await mine()).map((x) => x.target), ['name']);

    assert.equal((await send(ctx, `${base}/profile-notice`, owner, { target: 'name', reason: 'chửi' })).statusCode, 400);
    assert.equal((await send(ctx, `/admin/v1/users/${crypto.randomUUID()}/profile-notice`, owner, { target: 'name', reason: 'other' })).statusCode, 404);
    const logs = (await d.select().from(s.adminAuditLog)).filter((l) => l.action === 'user.profile_notice');
    assert.equal(logs.length, 3);
    assert.deepEqual(logs[0].meta, { target: 'name', reason: 'impersonation' });
  } finally {
    await ctx.close();
    await rm(dir, { recursive: true, force: true });
  }
});
