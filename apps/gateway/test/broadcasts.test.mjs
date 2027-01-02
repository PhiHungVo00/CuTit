import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { dispatchBroadcast, processDueBroadcasts, purgeOldBroadcastDeliveries } from '../dist/services/push/broadcasts.js';
import { bearer, codeFor, createAdmin, enrollFully, makeAdminApp, registerUser } from './admin-helpers.mjs';
import { testDbProvider } from './helpers.mjs';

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
  }, { dbp: testDbProvider(),
    push: { provider: fake.provider } });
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

  // 8. Xóa cứng bản nháp: chỉ owner, chỉ trạng thái draft chưa xác nhận gửi; chặn xóa sent/cancelled/missing
  assert.equal((await app.inject({
    method: 'DELETE', url: `/admin/v1/broadcasts/${draft.id}`, headers: bearer(ownerSession.accessToken)
  })).statusCode, 409);
  assert.equal((await app.inject({
    method: 'DELETE', url: `/admin/v1/broadcasts/${draft2.id}`, headers: bearer(ownerSession.accessToken)
  })).statusCode, 409);
  assert.equal((await app.inject({
    method: 'DELETE', url: `/admin/v1/broadcasts/${randomUUID()}`, headers: bearer(ownerSession.accessToken)
  })).statusCode, 404);

  const draftToDelete = (await app.inject({
    method: 'POST', url: '/admin/v1/broadcasts', headers: bearer(ownerSession.accessToken), payload: sampleDraft
  })).json();
  assert.equal((await app.inject({
    method: 'DELETE', url: `/admin/v1/broadcasts/${draftToDelete.id}`, headers: bearer(editorSession.accessToken)
  })).statusCode, 403);
  const delRes = await app.inject({
    method: 'DELETE', url: `/admin/v1/broadcasts/${draftToDelete.id}`, headers: bearer(ownerSession.accessToken)
  });
  assert.equal(delRes.statusCode, 200, delRes.body);
  assert.deepEqual(delRes.json(), { id: draftToDelete.id, deleted: true });
  assert.equal((await db.select().from(schema.pushBroadcasts).where(eq(schema.pushBroadcasts.id, draftToDelete.id))).length, 0);
  const delAudits = await db.select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.targetId, draftToDelete.id));
  assert.ok(delAudits.some((a) => a.action === 'broadcast.delete'));
});

test('broadcast push (review2): family_id revoke, lease/snapshot recovery, localeFilter, skipped vs invalid, quota/minInterval, TOTP rate limit', { timeout: 60_000 }, async (t) => {
  const fake = makeFakePush();
  const notifications = [];
  const ctx = await makeAdminApp({
    CHAT_ENABLED: 'true',
    PUSH_PROVIDER: 'fcm',
    MIN_ANNOUNCEMENT_BUILD: '1000060',
    BROADCAST_MAX_PER_DAY: '2'
  }, {
    dbp: testDbProvider(),
    push: { provider: fake.provider },
    mail: {
      name: 'fake',
      available: () => true,
      send: async (to, subjectVi) => { notifications.push({ to, subjectVi }); }
    }
  });
  t.after(() => ctx.close());

  const { app } = ctx;
  const db = await ctx.dbp.get();
  const owner = await createAdmin(ctx, 'bowner2', 'owner');
  await db.update(schema.adminAccounts).set({ email: 'owner2@example.test' }).where(eq(schema.adminAccounts.id, owner.userId));
  const ownerSession = await enrollFully(ctx, 'bowner2');
  const totpNext = () => {
    ctx.advance(31_000);
    return codeFor(ownerSession.secret, ctx.state.now);
  };

  // A. Đăng xuất 1 máy (everywhere: false) và reuse refresh token xóa push_tokens theo family_id
  const uSingle = await registerUser(ctx, 'single_logout');
  const loginRes = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { username: 'single_logout', password: 'ca-phe-sua-da-42' } });
  assert.equal(loginRes.statusCode, 200);
  const { accessToken: singleAccess, refreshToken: singleRefresh } = loginRes.json();
  const tSingle = 's'.repeat(28) + '01';
  assert.equal((await app.inject({
    method: 'PUT', url: '/v1/push/announcements', headers: bearer(singleAccess),
    payload: { optIn: true, consentId: randomUUID(), token: tSingle, platform: 'android', appBuild: 1000060, locale: 'vi', announcementCapable: true }
  })).statusCode, 204);
  const [tokBefore] = await db.select().from(schema.pushTokens).where(eq(schema.pushTokens.token, tSingle));
  assert.ok(tokBefore?.familyId);
  assert.equal((await app.inject({
    method: 'POST', url: '/v1/auth/logout',
    payload: { refreshToken: singleRefresh, everywhere: false }
  })).statusCode, 204);
  const tokAfterLogout = await db.select().from(schema.pushTokens).where(eq(schema.pushTokens.token, tSingle));
  assert.equal(tokAfterLogout.length, 0);

  // Reuse refresh token ⇒ thu hồi họ + xóa push token
  const loginRes2 = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { username: 'single_logout', password: 'ca-phe-sua-da-42' } });
  const r2a = loginRes2.json();
  const rot = await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refreshToken: r2a.refreshToken } });
  assert.equal(rot.statusCode, 200);
  const rot2 = await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refreshToken: rot.json().refreshToken } });
  assert.equal(rot2.statusCode, 200);
  const tReuse = 'r'.repeat(28) + '02';
  assert.equal((await app.inject({
    method: 'PUT', url: '/v1/push/announcements', headers: bearer(rot2.json().accessToken),
    payload: { optIn: true, consentId: randomUUID(), token: tReuse, platform: 'android', appBuild: 1000060, locale: 'vi', announcementCapable: true }
  })).statusCode, 204);
  const reuseRes = await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refreshToken: r2a.refreshToken } });
  assert.equal(reuseRes.statusCode, 401);
  assert.equal((await db.select().from(schema.pushTokens).where(eq(schema.pushTokens.token, tReuse))).length, 0);
  void uSingle;

  // B. Hai người học vi + en để test localeFilter re-check & skipped vs invalid
  const uVi = await registerUser(ctx, 'loc_vi');
  const uSwap = await registerUser(ctx, 'loc_swap');
  const tVi = 'v'.repeat(28) + '01';
  const tSwap = 'w'.repeat(28) + '02';
  assert.equal((await app.inject({
    method: 'PUT', url: '/v1/push/announcements', headers: bearer(uVi.appAccessToken),
    payload: { optIn: true, consentId: randomUUID(), token: tVi, platform: 'android', appBuild: 1000060, locale: 'vi', announcementCapable: true }
  })).statusCode, 204);
  assert.equal((await app.inject({
    method: 'PUT', url: '/v1/push/announcements', headers: bearer(uSwap.appAccessToken),
    payload: { optIn: true, consentId: randomUUID(), token: tSwap, platform: 'android', appBuild: 1000060, locale: 'vi', announcementCapable: true }
  })).statusCode, 204);

  // Tạo nháp chỉ gửi 'vi'
  const viDraft = (await app.inject({
    method: 'POST', url: '/admin/v1/broadcasts', headers: bearer(ownerSession.accessToken),
    payload: { ...sampleDraft, localeFilter: 'vi' }
  })).json();
  await app.inject({ method: 'POST', url: `/admin/v1/broadcasts/${viDraft.id}/preview`, headers: bearer(ownerSession.accessToken) });
  const cRes = await app.inject({
    method: 'POST', url: `/admin/v1/broadcasts/${viDraft.id}/confirm`, headers: bearer(ownerSession.accessToken),
    payload: { mode: 'now', expectedCount: 2, code: totpNext() }
  });
  assert.equal(cRes.statusCode, 200, cRes.body);

  // Giả lập worker sập ở trạng thái sending nhưng CHƯA snapshot (snapshotDone = false), lease hết hạn
  const [swapRow] = await db.select().from(schema.pushTokens).where(eq(schema.pushTokens.token, tSwap));
  const [viRow] = await db.select().from(schema.pushTokens).where(eq(schema.pushTokens.token, tVi));
  await db.update(schema.pushBroadcasts).set({
    status: 'sending',
    startedAt: new Date(ctx.state.now - 10 * 60_000),
    snapshotDone: false,
    leaseUntil: new Date(ctx.state.now - 1_000)
  }).where(eq(schema.pushBroadcasts.id, viDraft.id));

  // Đổi locale của tSwap sang 'en' sau khi snapshot: insert sẵn deliveries để kiểm tra re-check
  await db.insert(schema.pushBroadcastDeliveries).values([
    { broadcastId: viDraft.id, tokenId: viRow.id, status: 'queued', attempts: 0 },
    { broadcastId: viDraft.id, tokenId: swapRow.id, status: 'queued', attempts: 0 }
  ]);
  await db.update(schema.pushTokens).set({ locale: 'en' }).where(eq(schema.pushTokens.id, swapRow.id));

  await processDueBroadcasts({
    db: ctx.dbp,
    provider: fake.provider,
    minAppBuild: 1000060,
    pushEnabled: async () => true,
    broadcastEnabled: async () => true,
    log: app.log,
    now: () => new Date(ctx.state.now)
  });

  // Chỉ tVi được gửi; tSwap bị skipped (KHÔNG đếm vào invalidTokenCount)
  assert.deepEqual(fake.sent.flatMap((c) => c.tokens), [tVi]);
  const [afterVi] = await db.select().from(schema.pushBroadcasts).where(eq(schema.pushBroadcasts.id, viDraft.id));
  assert.equal(afterVi.status, 'sent');
  assert.equal(afterVi.snapshotDone, true);
  assert.equal(afterVi.sentCount, 1);
  assert.equal(afterVi.skippedCount, 1);
  assert.equal(afterVi.invalidTokenCount, 0);

  // C. minIntervalMs (4 giờ) được kiểm dù BROADCAST_MAX_PER_DAY = 2
  const draftGap = (await app.inject({
    method: 'POST', url: '/admin/v1/broadcasts', headers: bearer(ownerSession.accessToken),
    payload: { ...sampleDraft, localeFilter: 'vi' }
  })).json();
  await app.inject({ method: 'POST', url: `/admin/v1/broadcasts/${draftGap.id}/preview`, headers: bearer(ownerSession.accessToken) });
  const gapRes = await app.inject({
    method: 'POST', url: `/admin/v1/broadcasts/${draftGap.id}/confirm`, headers: bearer(ownerSession.accessToken),
    payload: { mode: 'now', expectedCount: 1, code: totpNext() }
  });
  assert.equal(gapRes.statusCode, 429);

  // D. Hủy sau khi đã startedAt vẫn bị tính hạn mức 24h (giữa lúc chưa hết hạn access token 10 phút)
  await db.update(schema.pushBroadcasts).set({
    status: 'cancelled',
    cancelledAt: new Date(ctx.state.now - 10_000)
  }).where(eq(schema.pushBroadcasts.id, viDraft.id));
  const [countedCancelled] = await db.select().from(schema.pushBroadcasts).where(eq(schema.pushBroadcasts.id, viDraft.id));
  assert.equal(countedCancelled.status, 'cancelled');
  assert.ok(countedCancelled.startedAt);
  const statsRes = await app.inject({ method: 'GET', url: '/admin/v1/broadcasts/stats', headers: bearer(ownerSession.accessToken) });
  assert.equal(statsRes.statusCode, 200);
  assert.equal(statsRes.json().sentLast24h, 1);

  // E. Kiểm rate-limit TOTP theo IP trên /confirm (5 sai -> lần 6 429 + audit rate_limited + cảnh báo totp_failures)
  const wrong = () => {
    const r = totpNext();
    return r === '111111' ? '222222' : '111111';
  };
  for (let i = 0; i < 5; i++) {
    const res = await app.inject({
      method: 'POST', url: `/admin/v1/broadcasts/${draftGap.id}/confirm`,
      remoteAddress: '198.51.100.9',
      headers: bearer(ownerSession.accessToken),
      payload: { mode: 'now', expectedCount: 1, code: wrong() }
    });
    assert.equal(res.statusCode, 403);
  }
  const blocked = await app.inject({
    method: 'POST', url: `/admin/v1/broadcasts/${draftGap.id}/confirm`,
    remoteAddress: '198.51.100.9',
    headers: bearer(ownerSession.accessToken),
    payload: { mode: 'now', expectedCount: 1, code: wrong() }
  });
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.json().error, 'rate_limited');
  const rateAudit = (await db.select().from(schema.adminAuditLog)).filter((a) => a.action === 'auth.failed' && a.meta?.stage === 'broadcast_totp' && a.meta?.reason === 'rate_limited');
  assert.equal(rateAudit.length, 1);
  await app.adminAlerts.flush();
  assert.ok(notifications.length >= 1);
});
