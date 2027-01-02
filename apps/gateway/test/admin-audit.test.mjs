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
    assert.equal((await get(ctx, '/admin/v1/audit?actor=', owner)).statusCode, 400);
  } finally {
    await ctx.close();
  }
});

test('nhật ký: trả actorUsername và targetName (không lộ email/nội dung riêng), lọc theo người làm', async () => {
  const { ctx, owner } = await setup();
  try {
    const d = await ctx.db();
    const support = await createAdmin(ctx, 'nv.support', 'support');
    const wildcardAdmin = await createAdmin(ctx, 'a_b.mod', 'editor');
    const decoyAdmin = await createAdmin(ctx, 'axb.mod', 'editor');
    const ownerInfo = await (await get(ctx, '/admin/v1/session', owner)).json();
    const ownerId = ownerInfo.userIdShort;
    const [ownerRow] = (await d.select({ id: s.adminAccounts.id, username: s.adminAccounts.username }).from(s.adminAccounts))
      .filter((r) => r.username === 'chu.app');

    // Người học có mật khẩu (+ email không được lộ)
    const learner = await registerUser(ctx, 'lan.anh');
    await d.insert(s.identities).values({
      userId: learner.userId,
      provider: 'email',
      subject: 'lan.anh@example.com',
      display: 'l***@example.com',
      emailVerified: true
    });

    // Khách chỉ có email (không mật khẩu, không profile) => targetName phải là null (không lộ email)
    const [emailOnlyUser] = await d.insert(s.users).values({ isGuest: false }).returning({ id: s.users.id });
    await d.insert(s.identities).values({
      userId: emailOnlyUser.id,
      provider: 'email',
      subject: 'rieng.tu@example.com',
      display: 'r***@example.com',
      emailVerified: true
    });

    // Khách có social profile (handle / displayName)
    const [socialUser] = await d.insert(s.users).values({ isGuest: true }).returning({ id: s.users.id });
    await d.insert(s.socialProfiles).values({ userId: socialUser.id, displayName: 'Tên Hiển Thị', handle: 'ten_ban' });

    // Sự kiện nhóm, thông báo đẩy, mục nội dung, âm thanh
    const now = Date.now();
    const [ev] = await d.insert(s.privateEvents).values({
      title: 'Sự kiện mùa xuân',
      state: 'draft',
      createdBy: ownerRow.id,
      version: 1,
      questions: [],
      startsAt: new Date(now + 60_000),
      endsAt: new Date(now + 120_000),
      expiresAt: new Date(now + 180_000)
    }).returning({ id: s.privateEvents.id });

    const [bc] = await d.insert(s.pushBroadcasts).values({
      titleVi: 'Thông báo học mới',
      bodyVi: 'Nội dung VI',
      titleEn: 'New lesson',
      bodyEn: 'Body EN',
      targetPath: '/path'
    }).returning({ id: s.pushBroadcasts.id });

    await d.insert(s.contentEntries).values({
      id: 'w-audit-1',
      kind: 'word',
      rev: 1,
      status: 'draft',
      origin: 'manual',
      doc: { id: 'w-audit-1', vi: 'bánh mì', en: 'banh mi' }
    });

    const [audio] = await d.insert(s.contentAudio).values({
      text: 'xin chào',
      dialect: 'north',
      blobKey: 'content/audio/' + 'a'.repeat(64) + '.wav',
      sha256: 'a'.repeat(64),
      status: 'in_review',
      origin: 'upload'
    }).returning({ id: s.contentAudio.id });

    // Ghi các dòng nhật ký mẫu
    const baseAt = new Date('2026-12-10T10:00:00.000Z');
    await d.insert(s.adminAuditLog).values([
      { actorKind: 'user', actorUserId: ownerRow.id, action: 'role.grant', targetType: 'admin_account', targetId: support.userId, meta: {}, createdAt: baseAt },
      { actorKind: 'user', actorUserId: ownerRow.id, action: 'user.lock', targetType: 'user', targetId: learner.userId, meta: {}, createdAt: baseAt },
      { actorKind: 'user', actorUserId: ownerRow.id, action: 'user.view', targetType: 'user', targetId: emailOnlyUser.id, meta: {}, createdAt: baseAt },
      { actorKind: 'user', actorUserId: ownerRow.id, action: 'user.view', targetType: 'user', targetId: socialUser.id, meta: {}, createdAt: baseAt },
      { actorKind: 'user', actorUserId: ownerRow.id, action: 'event.create', targetType: 'private_event', targetId: ev.id, meta: {}, createdAt: baseAt },
      { actorKind: 'user', actorUserId: ownerRow.id, action: 'broadcast.create', targetType: 'push_broadcast', targetId: bc.id, meta: {}, createdAt: baseAt },
      { actorKind: 'user', actorUserId: ownerRow.id, action: 'content.create', targetType: 'word', targetId: 'w-audit-1', meta: {}, createdAt: baseAt },
      { actorKind: 'user', actorUserId: ownerRow.id, action: 'content.audio_upload', targetType: 'content_audio', targetId: audio.id, meta: {}, createdAt: baseAt },
      { actorKind: 'user', actorUserId: support.userId, action: 'feedback.status', targetType: 'feedback', targetId: '99999999-9999-4999-8999-999999999999', meta: {}, createdAt: baseAt },
      { actorKind: 'user', actorUserId: wildcardAdmin.userId, action: 'content.update', targetType: 'user', targetId: 'khong-phai-uuid', meta: {}, createdAt: baseAt },
      { actorKind: 'user', actorUserId: decoyAdmin.userId, action: 'content.update', targetType: 'chat_report', targetId: '88888888-8888-4888-8888-888888888888', meta: {}, createdAt: baseAt },
      { actorKind: 'cli', actorUserId: null, action: 'account.create', targetType: 'admin_account', targetId: ownerRow.id, meta: {}, createdAt: baseAt }
    ]);

    const all = (await get(ctx, '/admin/v1/audit?from=2026-12-10&to=2026-12-10&limit=50', owner)).json().items;
    const find = (pred) => all.find(pred);

    // Kiểm actorUsername + targetName + rút gọn targetId
    const roleGrant = find((r) => r.action === 'role.grant');
    assert.equal(roleGrant.actorUsername, 'chu.app');
    assert.equal(roleGrant.targetName, 'nv.support');
    assert.equal(roleGrant.targetId, support.userId.slice(0, 8));

    const userLock = find((r) => r.action === 'user.lock');
    assert.equal(userLock.targetName, 'lan.anh');
    assert.equal(userLock.targetId, learner.userId.slice(0, 8));

    const emailOnly = find((r) => r.action === 'user.view' && r.targetId === emailOnlyUser.id.slice(0, 8));
    assert.equal(emailOnly.targetName, null);

    const social = find((r) => r.action === 'user.view' && r.targetId === socialUser.id.slice(0, 8));
    assert.equal(social.targetName, 'ten_ban');

    assert.equal(find((r) => r.action === 'event.create').targetName, 'Sự kiện mùa xuân');
    assert.equal(find((r) => r.action === 'broadcast.create').targetName, 'Thông báo học mới');
    assert.equal(find((r) => r.action === 'content.create' && r.targetId === 'w-audit-1').targetName, 'bánh mì');
    assert.equal(find((r) => r.action === 'content.audio_upload').targetName, 'xin chào (north)');
    assert.equal(find((r) => r.action === 'feedback.status').targetName, null);
    const nonUuid = find((r) => r.targetType === 'user' && r.targetId === 'khong-ph');
    assert.ok(nonUuid);
    assert.equal(nonUuid.actorUsername, 'a_b.mod');
    assert.equal(nonUuid.targetName, null);
    assert.equal(find((r) => r.targetType === 'chat_report').targetName, null);

    const cliRow = find((r) => r.actorKind === 'cli');
    assert.equal(cliRow.actorUsername, null);
    assert.equal(cliRow.targetName, 'chu.app');

    // Lọc theo người làm: tên đầy đủ, không phân biệt hoa thường, cli, đầu mã admin, thoát ký tự đại diện LIKE
    const byOwner = (await get(ctx, '/admin/v1/audit?from=2026-12-10&to=2026-12-10&actor=CHU', owner)).json().items;
    assert.equal(byOwner.length, 8);
    assert.ok(byOwner.every((r) => r.actorUsername === 'chu.app'));

    const byCli = (await get(ctx, '/admin/v1/audit?from=2026-12-10&to=2026-12-10&actor=CLI', owner)).json().items;
    assert.equal(byCli.length, 1);
    assert.equal(byCli[0].actorKind, 'cli');

    const byShortId = (await get(ctx, `/admin/v1/audit?from=2026-12-10&to=2026-12-10&actor=${ownerId}`, owner)).json().items;
    assert.equal(byShortId.length, 8);

    const byWildcard = (await get(ctx, '/admin/v1/audit?from=2026-12-10&to=2026-12-10&actor=a_b', owner)).json().items;
    assert.equal(byWildcard.length, 1);
    assert.equal(byWildcard[0].actorUsername, 'a_b.mod');

    const combined = (await get(ctx, '/admin/v1/audit?from=2026-12-10&to=2026-12-10&actor=chu.app&action=user.view', owner)).json().items;
    assert.equal(combined.length, 2);

    // Chấp nhận action lạ ở đầu ra (lùi phiên bản) và lấy tên người làm đã xóa từ meta.username của account.delete
    const deletedAdminId = '55555555-5555-4555-8555-555555555555';
    const deletedBadMetaId = '66666666-6666-4666-8666-666666666666';
    const fallbackAt = new Date('2026-12-11T10:00:00.000Z');
    await d.insert(s.adminAuditLog).values([
      { actorKind: 'user', actorUserId: deletedAdminId, action: 'future.rollback_action', targetType: 'runtime_settings', targetId: null, meta: {}, createdAt: fallbackAt },
      { actorKind: 'user', actorUserId: ownerRow.id, action: 'account.delete', targetType: 'admin_account', targetId: deletedAdminId, meta: { username: 'ten_cu' }, createdAt: fallbackAt },
      { actorKind: 'user', actorUserId: ownerRow.id, action: 'account.delete', targetType: 'admin_account', targetId: deletedAdminId, meta: { username: 'nv_da_xoa' }, createdAt: fallbackAt },
      { actorKind: 'user', actorUserId: deletedBadMetaId, action: 'user.view', targetType: 'user', targetId: learner.userId, meta: {}, createdAt: fallbackAt },
      { actorKind: 'user', actorUserId: ownerRow.id, action: 'account.delete', targetType: 'admin_account', targetId: deletedBadMetaId, meta: { username: 123 }, createdAt: fallbackAt }
    ]);
    const fallbackRes = await get(ctx, '/admin/v1/audit?from=2026-12-11&to=2026-12-11&limit=50', owner);
    assert.equal(fallbackRes.statusCode, 200, fallbackRes.body);
    const fallbackItems = fallbackRes.json().items;
    const unknownRow = fallbackItems.find((r) => r.action === 'future.rollback_action');
    assert.ok(unknownRow);
    assert.equal(unknownRow.actorUsername, 'nv_da_xoa');
    const badMetaRow = fallbackItems.find((r) => r.action === 'user.view');
    assert.equal(badMetaRow.actorUsername, null);
  } finally {
    await ctx.close();
  }
});
