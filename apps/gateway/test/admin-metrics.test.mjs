import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { schema } from '../dist/db/client.js';
import { quotaDay } from '../dist/pipeline/QuotaStore.js';
import { adminMetricsRoutes } from '../dist/routes/admin/metrics.js';
import { ADMIN_ORIGIN, bearer, createAdmin, enrollFully, makeAdminApp, makeStaff, registerUser } from './admin-helpers.mjs';

test('số liệu: chỉ chủ app; chỉ số đếm, không định danh người học', async () => {
  const ctx = await makeAdminApp({ RATE_LIMIT_PER_MINUTE: '1000', GLOBAL_MAX_TURNS_PER_DAY: '100', GLOBAL_MAX_LLM_TOKENS_PER_DAY: '1000' });
  try {
    await makeStaff(ctx, 'chu.app');
    const { accessToken: owner } = await enrollFully(ctx, 'chu.app');
    const u = await registerUser(ctx, 'lan.anh');
    const get = (token) => ctx.app.inject({ url: '/admin/v1/metrics', headers: token ? bearer(token) : {} });

    assert.equal((await get()).statusCode, 401);
    assert.equal((await get(u.appAccessToken)).statusCode, 401);
    const staffTokens = new Map();
    for (const role of ['editor', 'reviewer', 'support']) {
      await createAdmin(ctx, `nv.${role}`, role);
      const token = (await enrollFully(ctx, `nv.${role}`)).accessToken;
      staffTokens.set(role, token);
      assert.equal((await get(token)).statusCode, 403, role);
    }

    const d = await ctx.db();
    const now = ctx.clock();
    const today = quotaDay(now);
    await d.insert(schema.chatRestrictions).values({ userId: u.userId, reason: 'thử', createdAt: now });

    // AI usage vs daily limit
    await d.insert(schema.aiGlobalUsage).values([
      { usageDay: today, capability: 'turn', units: 25 },
      { usageDay: today, capability: 'mail', units: 4 }
    ]);

    // Storage aggregates (active vs purged)
    const [fb] = await d.insert(schema.feedbackReports).values({
      userId: u.userId,
      kind: 'bug',
      body: 'Góp ý thử nghiệm để kiểm số liệu lưu trữ.',
      context: { appVersion: '1.0.0', build: '1', platform: 'web', osVersion: 'test', locale: 'vi', route: '/', recentRoutes: [] }
    }).returning({ id: schema.feedbackReports.id });
    await d.insert(schema.feedbackFiles).values([
      { feedbackId: fb.id, blobKey: `feedback/${fb.id}/a.png`, media: 'image', contentType: 'image/png', bytes: 1500 },
      { feedbackId: fb.id, blobKey: `feedback/${fb.id}/b.png`, media: 'image', contentType: 'image/png', bytes: 9999, purgedAt: now }
    ]);
    const [conv] = await d.insert(schema.conversations).values({ kind: 'dm', dmKey: `${u.userId}:peer` }).returning({ id: schema.conversations.id });
    const [group] = await d.insert(schema.conversations).values({ kind: 'group', title: 'private group' }).returning({ id: schema.conversations.id });
    const [dissolved] = await d.insert(schema.conversations).values({ kind: 'group', title: 'private dissolved group' }).returning({ id: schema.conversations.id });
    await d.insert(schema.conversationMembers).values([
      { conversationId: group.id, userId: u.userId, role: 'owner' },
      { conversationId: dissolved.id, userId: u.userId, role: 'member', leftAt: now }
    ]);
    const [peer] = await d.insert(schema.users).values({}).returning({ id: schema.users.id });
    await d.insert(schema.userBlocks).values({ blockerId: u.userId, blockedId: peer.id });
    await d.insert(schema.chatMessages).values([
      { conversationId: conv.id, seq: 1, kind: 'text', body: 'private message', createdAt: now },
      { conversationId: group.id, seq: 1, kind: 'text', body: 'private group message', createdAt: now },
      { conversationId: group.id, seq: 2, kind: 'text', createdAt: new Date(now.getTime() - 8 * 86_400_000) }
    ]);
    const statusAudit = { actorKind: 'user', action: 'feedback.status', targetType: 'feedback' };
    await d.insert(schema.adminAuditLog).values([
      { ...statusAudit, targetId: fb.id, meta: { from: 'received', to: 'done' }, createdAt: now },
      { ...statusAudit, targetId: fb.id, meta: { from: 'in_progress', to: 'done' }, createdAt: now },
      { ...statusAudit, targetId: randomUUID(), meta: { from: 'done', to: 'done' }, createdAt: now },
      { ...statusAudit, targetId: randomUUID(), meta: { from: 'received', to: 'done' }, createdAt: new Date(now.getTime() - 8 * 86_400_000) }
    ]);
    await d.insert(schema.aiUsage).values({ userId: u.userId, usageDayUtc: today, capability: 'tts', units: 123 });
    await d.insert(schema.chatAttachments).values([
      { conversationId: conv.id, uploaderId: u.userId, blobKey: `chat/${conv.id}/a.webp`, media: 'image', contentType: 'image/webp', bytes: 2048 },
      { conversationId: conv.id, uploaderId: u.userId, blobKey: `chat/${conv.id}/b.webp`, media: 'image', contentType: 'image/webp', bytes: 5000, purgedAt: now }
    ]);
    await d.insert(schema.audioAssets).values({ hash: `h-${randomUUID()}`, kind: 'tts_cache', storageKey: 'tts/test.wav' });
    await d.insert(schema.blobDeletions).values({ blobKey: 'feedback/old/x.png', reason: 'retry' });

    // Content aggregates
    await d.insert(schema.contentEntries).values([
      { id: 'w-m1', kind: 'word', rev: 1, status: 'draft', origin: 'manual', doc: { vi: 'một', en: 'one' } },
      { id: 'w-m2', kind: 'word', rev: 1, status: 'in_review', origin: 'manual', doc: { vi: 'hai', en: 'two' } },
      { id: 'w-m3', kind: 'word', rev: 1, status: 'approved', origin: 'manual', doc: { vi: 'ba', en: 'three' }, deprecated: true }
    ]);
    await d.insert(schema.contentAudio).values([
      { text: 'xin chào', dialect: 'north', blobKey: 'audio/1.wav', sha256: 'a'.repeat(64), status: 'in_review', origin: 'upload', needsHuman: true },
      { text: 'cảm ơn', dialect: 'north', blobKey: 'audio/2.wav', sha256: 'b'.repeat(64), status: 'approved', origin: 'seed', needsHuman: false }
    ]);
    await d.insert(schema.contentJobs).values([
      { kind: 'import', status: 'queued', payload: {} },
      { kind: 'tts', status: 'failed', payload: {}, error: 'err' }
    ]);
    await d.insert(schema.contentReleases).values({ version: 3, manifest: {}, snapshot: {} });

    const r = await get(owner);
    assert.equal(r.statusCode, 200);
    const body = r.json();
    assert.equal(body.users.total, 2);
    assert.equal(body.social.activeRestrictions, 1);
    assert.equal(body.social.activeChatGroups, 1);
    assert.equal(body.social.chatBlocks, 1);
    assert.deepEqual(body.messagesByKind7d, { dm: 1, group: 1 });
    assert.deepEqual(body.feedbackHandled, { last7d: 1, last30d: 2 });
    assert.deepEqual(body.ttsQuota, { accountLimit: 15000, guestLimit: 15000, highestAccountUse: 123, highestGuestUse: 0 });
    assert.doesNotMatch(r.body, /private (message|group)/);

    assert.equal((await ctx.app.inject({ url: '/admin/v1/metrics/health' })).statusCode, 401);
    assert.equal((await ctx.app.inject({ url: '/admin/v1/metrics/health', headers: bearer(u.appAccessToken) })).statusCode, 401);
    for (const role of ['editor', 'reviewer', 'support']) {
      assert.equal((await ctx.app.inject({ url: '/admin/v1/metrics/health', headers: bearer(staffTokens.get(role)) })).statusCode, 403, role);
    }
    const health = await ctx.app.inject({ url: '/admin/v1/metrics/health', headers: { ...bearer(owner), origin: ADMIN_ORIGIN } });
    assert.equal(health.statusCode, 200);
    assert.equal(health.headers['access-control-allow-origin'], ADMIN_ORIGIN);
    assert.deepEqual(health.json(), { gateway: 'healthy', database: 'healthy', timestamp: now.toISOString() });

    const turnRow = body.ai.find((a) => a.capability === 'turn');
    assert.deepEqual(turnRow, { capability: 'turn', today: 25, last7d: 25, dailyLimit: 100, todayPct: 25 });
    const mailRow = body.ai.find((a) => a.capability === 'mail');
    assert.deepEqual(mailRow, { capability: 'mail', today: 4, last7d: 4, dailyLimit: null, todayPct: null });

    assert.deepEqual(body.storage, {
      feedbackFiles: 1,
      feedbackBytes: 1500,
      chatFiles: 1,
      chatBytes: 2048,
      audioAssets: 1,
      pendingBlobDeletions: 1
    });
    assert.deepEqual(body.content, {
      latestReleaseVersion: 3,
      entries: { draft: 1, in_review: 1, approved: 1, rejected: 0, superseded: 0, deprecated: 1 },
      audio: { draft: 0, in_review: 1, approved: 1, rejected: 0, superseded: 0, needsHuman: 1 },
      jobs: { queued: 1, running: 0, ready: 0, failed: 1, accepted: 0 }
    });

    assert.equal(r.body.includes(u.userId), false);
    assert.equal(r.body.includes('lan.anh'), false);
    assert.equal(r.body.includes('Góp ý thử nghiệm'), false);
    assert.equal(r.body.includes('feedback/'), false);
  } finally {
    await ctx.close();
  }
});

test('ô sức khỏe báo DB không phản hồi mà vẫn nhận được phản hồi Gateway', async (t) => {
  const server = Fastify();
  t.after(() => server.close());
  server.get('/healthz/db', async (_req, reply) => reply.code(503).send({ status: 'db_unavailable' }));
  await server.register(adminMetricsRoutes, {
    prefix: '/admin/v1',
    clock: () => new Date('2026-12-27T00:00:00Z'),
    guard: (role) => async (req) => { req.log.debug({ role }, 'stub owner guard'); }
  });
  const health = await server.inject({ url: '/admin/v1/metrics/health' });
  assert.equal(health.statusCode, 200);
  assert.equal(health.headers['cache-control'], 'no-store');
  assert.deepEqual(health.json(), {
    gateway: 'healthy', database: 'db_unavailable', timestamp: '2026-12-27T00:00:00.000Z'
  });
});
