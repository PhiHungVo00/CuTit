import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { dispatchBroadcast, processDueBroadcasts, purgeOldBroadcastDeliveries } from '../dist/services/push/broadcasts.js';
import { bearer, codeFor, createAdmin, enrollFully, makeAdminApp, registerUser } from './admin-helpers.mjs';

const FORBIDDEN_FCM_KEYS = (k) => k === 'from' || k === 'message_type' || k.startsWith('google') || k.startsWith('gcm');

function makeFakePush() {
  const sent = [];
  const provider = {
    name: 'fake-fcm',
    async send(tokens, msg, consents) {
      sent.push({ tokens: [...tokens], msg, consents: consents ? new Map(consents) : undefined });
      return { invalid: [], retry: [], config: 0 };
    }
  };
  return { provider, sent };
}

const sampleDraft = {
  titleVi: 'Chào năm mới',
  bodyVi: 'Vào học ngay để nhận bài mới từ Bé Cu Tít.',
  titleEn: 'Happy new year',
  bodyEn: 'Jump in to explore new lessons with Bé Cu Tít.',
  targetPath: '/luyen-tap-chung',
  localeFilter: 'all'
};

test('broadcast push: RBAC, opt-in isolation, guest block, TOTP confirm, rate limit, cancel, idempotency', { timeout: 60_000 }, async (t) => {
  const fake = makeFakePush();
  const ctx = await makeAdminApp({
    CHAT_ENABLED: 'true',
    PUSH_PROVIDER: 'fcm',
    MIN_ANNOUNCEMENT_BUILD: '1000060',
    BROADCAST_MAX_PER_DAY: '1'
  }, { push: { provider: fake.provider } });
  t.after(() => ctx.close());

  const { app } = ctx;
  const db = await ctx.dbp.get();
  await createAdmin(ctx, 'bowner', 'owner');
  await createAdmin(ctx, 'beditor', 'editor');
  await createAdmin(ctx, 'breviewer', 'reviewer');
  const ownerSession = await enrollFully(ctx, 'bowner');
  const editorSession = await enrollFully(ctx, 'beditor');
  const reviewerSession = await enrollFully(ctx, 'breviewer');

  const totpNext = () => {
    ctx.advance(31_000);
    return codeFor(ownerSession.secret, ctx.state.now);
  };

  // 1. RBAC: chỉ owner mới truy cập /admin/v1/broadcasts*
  assert.equal((await app.inject({ method: 'GET', url: '/admin/v1/broadcasts' })).statusCode, 401);
  assert.equal((await app.inject({ method: 'GET', url: '/admin/v1/broadcasts', headers: bearer(editorSession.accessToken) })).statusCode, 403);
  assert.equal((await app.inject({ method: 'GET', url: '/admin/v1/broadcasts', headers: bearer(reviewerSession.accessToken) })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: '/admin/v1/broadcasts', headers: bearer(editorSession.accessToken), payload: sampleDraft })).statusCode, 403);

  // 2. Khách bị chặn bật thông báo hàng loạt
  const guestRes = await app.inject({ method: 'POST', url: '/v1/auth/guest' });
  assert.equal(guestRes.statusCode, 200, guestRes.body);
  const guestToken = guestRes.json().accessToken;
  const guestConsent = randomUUID();
  assert.equal((await app.inject({ method: 'GET', url: '/v1/push/preferences', headers: bearer(guestToken) })).statusCode, 403);
  assert.equal((await app.inject({
    method: 'PUT', url: '/v1/push/announcements', headers: bearer(guestToken),
    payload: { optIn: true, consentId: guestConsent, token: 'g'.repeat(30), platform: 'android', appBuild: 1000060, locale: 'vi', announcementCapable: true }
  })).statusCode, 403);

  // 3. Người học thật: build cũ bị từ chối; mặc định opt-in là false
  const u1 = await registerUser(ctx, 'learner_one');
  const u2 = await registerUser(ctx, 'learner_two');
  const u3 = await registerUser(ctx, 'learner_three');

  const oldBuildRes = await app.inject({
    method: 'PUT', url: '/v1/push/announcements', headers: bearer(u1.appAccessToken),
    payload: { optIn: true, consentId: randomUUID(), token: 'a'.repeat(30), platform: 'android', appBuild: 1000059, locale: 'vi', announcementCapable: true }
  });
  assert.equal(oldBuildRes.statusCode, 400);

  // Cả 2 người học bật thông báo hàng loạt (u1 tiếng Việt, u2 tiếng Anh)
  const c1 = randomUUID();
  const c2 = randomUUID();
  const t1 = 't'.repeat(28) + '01';
  const t2 = 't'.repeat(28) + '02';
  const tChatOnly = 't'.repeat(28) + '03';

  assert.equal((await app.inject({
    method: 'PUT', url: '/v1/push/announcements', headers: bearer(u1.appAccessToken),
    payload: { optIn: true, consentId: c1, token: t1, platform: 'android', appBuild: 1000060, locale: 'vi', announcementCapable: true }
  })).statusCode, 204);
  assert.equal((await app.inject({
    method: 'PUT', url: '/v1/push/announcements', headers: bearer(u2.appAccessToken),
    payload: { optIn: true, consentId: c2, token: t2, platform: 'android', appBuild: 1000061, locale: 'en', announcementCapable: true }
  })).statusCode, 204);

  // u3 chỉ có consent chat/gọi (không bật thông báo hàng loạt) ⇒ không được nhận broadcast
  await db.insert(schema.pushTokens).values({
    userId: u3.userId,
    token: tChatOnly,
    platform: 'android',
    appBuild: 1000060,
    locale: 'vi',
    consentId: randomUUID(),
    announcementsOptIn: false
  });

  const pref1 = (await app.inject({ method: 'GET', url: `/v1/push/preferences?consentId=${c1}`, headers: bearer(u1.appAccessToken) })).json();
  assert.equal(pref1.announcementsOptIn, true);
  assert.equal(pref1.deviceOptIn, true);

  // 4. Tạo nháp, xem trước, xác nhận kèm TOTP
  const draftRes = await app.inject({ method: 'POST', url: '/admin/v1/broadcasts', headers: bearer(ownerSession.accessToken), payload: sampleDraft });
  assert.equal(draftRes.statusCode, 201, draftRes.body);
  const draft = draftRes.json();

  // Chưa xem trước thì không được xác nhận
  assert.equal((await app.inject({
    method: 'POST', url: `/admin/v1/broadcasts/${draft.id}/confirm`, headers: bearer(ownerSession.accessToken),
    payload: { mode: 'now', expectedCount: 2, code: totpNext() }
  })).statusCode, 409);

  // Xem trước trả đủ vi/en và đúng số thiết bị (2: u1 vi + u2 en, loại u3 chat-only và guest)
  const previewRes = await app.inject({ method: 'POST', url: `/admin/v1/broadcasts/${draft.id}/preview`, headers: bearer(ownerSession.accessToken) });
  assert.equal(previewRes.statusCode, 200, previewRes.body);
  const preview = previewRes.json();
  assert.equal(preview.audienceEstimate, 2);
  assert.deepEqual(preview.byLocale, { vi: 1, en: 1 });

  // Sửa nháp ⇒ reset previewedAt
  assert.equal((await app.inject({
    method: 'PATCH', url: `/admin/v1/broadcasts/${draft.id}`, headers: bearer(ownerSession.accessToken),
    payload: { titleVi: 'Tin mới cập nhật' }
  })).statusCode, 200);
  assert.equal((await app.inject({
    method: 'POST', url: `/admin/v1/broadcasts/${draft.id}/confirm`, headers: bearer(ownerSession.accessToken),
    payload: { mode: 'now', expectedCount: 2, code: totpNext() }
  })).statusCode, 409);

  // Xem trước lại
  await app.inject({ method: 'POST', url: `/admin/v1/broadcasts/${draft.id}/preview`, headers: bearer(ownerSession.accessToken) });

  // Sai TOTP ⇒ 403
  const valid = codeFor(ownerSession.secret, ctx.state.now);
  assert.equal((await app.inject({
    method: 'POST', url: `/admin/v1/broadcasts/${draft.id}/confirm`, headers: bearer(ownerSession.accessToken),
    payload: { mode: 'now', expectedCount: 2, code: valid === '000000' ? '111111' : '000000' }
  })).statusCode, 403);

  // Sai expectedCount ⇒ 409 audience_changed
  assert.equal((await app.inject({
    method: 'POST', url: `/admin/v1/broadcasts/${draft.id}/confirm`, headers: bearer(ownerSession.accessToken),
    payload: { mode: 'now', expectedCount: 99, code: totpNext() }
  })).statusCode, 409);

  // Xác nhận đúng ⇒ status 'scheduled', scheduledAt = now
  const confirmRes = await app.inject({
    method: 'POST', url: `/admin/v1/broadcasts/${draft.id}/confirm`, headers: bearer(ownerSession.accessToken),
    payload: { mode: 'now', expectedCount: 2, code: totpNext() }
  });
  assert.equal(confirmRes.statusCode, 200, confirmRes.body);
  assert.equal(confirmRes.json().status, 'scheduled');

  // 5. Giới hạn tần suất: gửi thêm lần 2 trong 24h ⇒ 429
  const draft2 = (await app.inject({ method: 'POST', url: '/admin/v1/broadcasts', headers: bearer(ownerSession.accessToken), payload: sampleDraft })).json();
  await app.inject({ method: 'POST', url: `/admin/v1/broadcasts/${draft2.id}/preview`, headers: bearer(ownerSession.accessToken) });
  assert.equal((await app.inject({
    method: 'POST', url: `/admin/v1/broadcasts/${draft2.id}/confirm`, headers: bearer(ownerSession.accessToken),
    payload: { mode: 'now', expectedCount: 2, code: totpNext() }
  })).statusCode, 429);

  // 6. Thực thi gửi giả + kiểm payload FCM + chống gửi trùng khi chạy lại
  const dispatchDeps = {
    db: ctx.dbp,
    provider: fake.provider,
    minAppBuild: 1000060,
    pushEnabled: async () => true,
    broadcastEnabled: async () => true,
    log: app.log,
    now: () => new Date(ctx.state.now)
  };
  await processDueBroadcasts(dispatchDeps);
  assert.equal(fake.sent.length, 2); // 1 lô vi, 1 lô en
  for (const call of fake.sent) {
    assert.equal(call.msg.channel, 'announcements');
    assert.equal(call.msg.priority, 'normal');
    assert.equal(call.msg.data.type, 'announcement');
    assert.equal(call.msg.data.path, '/luyen-tap-chung');
    assert.ok(call.consents && call.consents.size === 1);
    for (const [k, v] of Object.entries(call.msg.data)) {
      assert.equal(FORBIDDEN_FCM_KEYS(k), false, `Forbidden FCM key: ${k}`);
      assert.equal(typeof v, 'string');
    }
  }
  const sentTokens = fake.sent.flatMap((c) => c.tokens).sort();
  assert.deepEqual(sentTokens, [t1, t2]);
  assert.equal(fake.sent.find((c) => c.tokens.includes(t1)).msg.title, 'Tin mới cập nhật');
  assert.equal(fake.sent.find((c) => c.tokens.includes(t2)).msg.title, 'Happy new year');

  // Chạy lại dispatchBroadcast (giả lập retry/restart) ⇒ không gửi trùng!
  await dispatchBroadcast(draft.id, dispatchDeps, { recoverSending: true });
  assert.equal(fake.sent.length, 2);

  // Kiểm số liệu gộp & không lộ PII
  const listRes = await app.inject({ method: 'GET', url: '/admin/v1/broadcasts', headers: bearer(ownerSession.accessToken) });
  assert.equal(listRes.statusCode, 200);
  const bodyText = listRes.body;
  assert.ok(!bodyText.includes(t1) && !bodyText.includes(t2) && !bodyText.includes(u1.userId));
  const stored = listRes.json().items.find((x) => x.id === draft.id);
  assert.equal(stored.status, 'sent');
  assert.equal(stored.targetCount, 2);
  assert.equal(stored.sentCount, 2);

  // 7. Hủy chiến dịch + dọn bảng giao hàng cũ + audit log
  assert.equal((await app.inject({
    method: 'POST', url: `/admin/v1/broadcasts/${draft2.id}/cancel`, headers: bearer(ownerSession.accessToken)
  })).statusCode, 200);
  const audits = await db.select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.targetId, draft.id));
  assert.ok(audits.some((a) => a.action === 'broadcast.create'));
  assert.ok(audits.some((a) => a.action === 'broadcast.update'));
  assert.ok(audits.some((a) => a.action === 'broadcast.preview'));
  assert.ok(audits.some((a) => a.action === 'broadcast.send_now'));

  const purged = await purgeOldBroadcastDeliveries(db, new Date(ctx.state.now + 15 * 86_400_000));
  assert.equal(purged, 2);
});
