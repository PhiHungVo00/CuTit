import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import Fastify from 'fastify';
import { AdminStatsSchema } from '@vietlearning/contracts/api/adminStats';
import { createDbProvider, schema } from '../dist/db/client.js';
import { quotaDay } from '../dist/pipeline/QuotaStore.js';
import { adminStatsRoutes } from '../dist/routes/admin/stats.js';

const db = createDbProvider({ PGLITE_DIR: 'memory://admin-stats' });
const server = Fastify();
after(async () => {
  await server.close();
  await db.close();
});

test('chặn vai trò khác và chỉ trả số gộp từ dữ liệu còn lưu', { timeout: 30_000 }, async () => {
  const now = new Date('2026-12-02T12:00:00Z');
  const prev = new Date('2026-11-30T23:59:00Z');
  const start = new Date('2026-12-01T00:00:00Z');
  const future = new Date('2026-12-03T00:00:00Z');
  const guard = (role) => async (req, reply) => {
    assert.equal(role, 'owner');
    if (req.headers.authorization !== role) return reply.code(403).send({ error: 'forbidden' });
  };
  const prefixes = [];
  const totalBytes = async (prefix) => {
    prefixes.push(prefix);
    if (prefix === 'content/') throw new Error('unavailable');
    return 900_000;
  };
  const config = {
    TURN_MONTHLY_BUDGET_GB: 0.01,
    CHAT_BLOB_TOTAL_CAP_MB: 1,
    BLOB_TOTAL_CAP_MB: 1,
    CONTENT_BLOB_CAP_MB: 2,
    QUOTA_ALERT_PCT: 80,
    MAIL_PROVIDER: 'none',
    MAIL_DAILY_CAP: 100
  };
  const effective = { GLOBAL_MAX_TURNS_PER_DAY: 10 };
  await server.register(adminStatsRoutes, {
    prefix: '/admin/v1',
    db, clock: () => now, config, blob: { totalBytes }, settings: { read: async () => ({ effective }) }, guard
  });
  assert.equal((await server.inject({ url: '/admin/v1/stats', headers: { authorization: 'editor' } })).statusCode, 403);
  assert.deepEqual(prefixes, []);

  const d = await db.get();
  const [a, b, locked] = [randomUUID(), randomUUID(), randomUUID()].sort();
  await d.insert(schema.users).values([{ id: a }, { id: b }, { id: locked, lockedAt: start, lockedReason: 'Test account' }]);
  await d.insert(schema.placementSessions).values([
    { id: randomUUID(), userId: a, stateJson: { secret: 'private-placement' }, finishedAt: now, estimateLevel: 2 },
    { id: randomUUID(), userId: b, stateJson: {}, finishedAt: now },
    { id: randomUUID(), userId: a, stateJson: {}, estimateLevel: 3 }
  ]);
  await d.insert(schema.identities).values([
    { userId: a, provider: 'google', subject: 'private-google', lastUsedAt: now },
    { userId: a, provider: 'password', subject: 'private-password' }
  ]);
  const familyId = randomUUID();
  await d.insert(schema.refreshTokens).values([
    { userId: a, tokenHash: 'private-active', expiresAt: future, familyId },
    { userId: a, tokenHash: 'private-revoked', expiresAt: future, familyId, revokedAt: start },
    { userId: a, tokenHash: 'private-expired', expiresAt: now },
    { userId: b, tokenHash: 'private-unlinked', expiresAt: future },
    { userId: locked, tokenHash: 'private-locked', expiresAt: future }
  ]);
  const friendshipId = randomUUID();
  const revision = randomUUID();
  await d.insert(schema.friendships).values({ id: friendshipId, userA: a, userB: b });
  await d.insert(schema.friendRequests).values([
    { fromUserId: a, toUserId: b, status: 'accepted', createdAt: new Date('2026-11-22T00:00:00Z'), resolvedAt: now },
    { fromUserId: b, toUserId: locked, status: 'declined', createdAt: start, resolvedAt: now }
  ]);
  await d.insert(schema.dailyActivity).values([
    { userId: a, day: '2026-11-29', seconds: 5000 },
    { userId: a, day: '2026-11-30', seconds: 1799 },
    { userId: b, day: '2026-12-02', seconds: 1860 }
  ]);
  await d.insert(schema.auditEvents).values([
    { type: 'auth.signin', outcome: 'success', userId: a, metadata: { provider: 'password' }, createdAt: start },
    { type: 'auth.signin', outcome: 'failure', metadata: { provider: 'password' }, createdAt: now },
    { type: 'auth.recover', outcome: 'success', createdAt: now },
    { type: 'auth.recover', outcome: 'failure', createdAt: future },
    { type: 'account.exported', outcome: 'success', createdAt: now },
    { type: 'account.deletion_scheduled', outcome: 'success', createdAt: now },
    { type: 'account.deleted', outcome: 'success', createdAt: now },
    { type: 'account.restored', outcome: 'success', createdAt: now },
    { type: 'friends.invite_accepted', outcome: 'success', createdAt: now },
    { type: 'auth.password_reset', outcome: 'failure', metadata: { method: 'email' }, createdAt: now },
    { type: 'auth.identity_linked', outcome: 'success', metadata: { provider: 'email' }, createdAt: now }
  ]);
  await d.insert(schema.contentReleases).values([
    { version: 2, manifest: {}, snapshot: { words: [
      { vi: ' private-từ ', en: 'One', reviewed: true },
      { vi: 'PRIVATE-TỪ', en: 'different', reviewed: true },
      { vi: 'another', en: 'two', reviewed: true },
      { vi: 'unreviewed', en: 'two', reviewed: false }
    ] } },
    { version: 1, manifest: {}, snapshot: {} }
  ]);
  await d.insert(schema.diligencePairs).values({ friendshipId, revision, createdAt: start, acceptedAt: now, invitedByA: true });
  await d.insert(schema.diligenceRuns).values({
    userId: a, revisions: [revision], target: 'private-target', dialect: 'north', version: 1,
    openedAt: start, completedAt: now, recorded: true
  });
  await d.insert(schema.friendChallenges).values({
    friendshipId, invitedByA: true, status: 'accepted', version: 1, questions: [], scoreA: 0, scoreB: 3, expiresAt: now
  });
  const eventId = randomUUID();
  await d.insert(schema.privateEvents).values({
    id: eventId, title: 'private-event', state: 'published', version: 1, questions: [],
    startsAt: start, endsAt: now, expiresAt: future, publishedAt: prev, publishedSeq: 1
  });
  const event = { title: 'private-event-state', version: 1, questions: [], startsAt: prev, endsAt: future, expiresAt: new Date('2026-12-04T00:00:00Z') };
  const publication = { publishedAt: prev, publishedSeq: 1 };
  await d.insert(schema.privateEvents).values([
    { ...event, state: 'draft' },
    { ...event, state: 'approved' },
    { ...event, state: 'published', ...publication, startsAt: now },
    { ...event, state: 'published', ...publication, startsAt: future, endsAt: new Date('2026-12-03T12:00:00Z') },
    { ...event, state: 'cancelled', ...publication, cancelledAt: now }
  ]);
  await d.insert(schema.privateEventEntries).values([
    { eventId, userId: a, score: 0 }, { eventId, userId: b }, { eventId, userId: locked, withdrawn: true }
  ]);
  const conversationId = randomUUID();
  await d.insert(schema.conversations).values({ id: conversationId, kind: 'group', title: 'private-chat' });
  await d.insert(schema.chatAttachments).values([
    { conversationId, blobKey: 'chat/private-1.webp', media: 'image', contentType: 'image/webp', bytes: 100 },
    { conversationId, blobKey: 'chat/private-2.webp', media: 'image', contentType: 'image/webp', bytes: 900, purgedAt: now }
  ]);
  const [video, voice] = [randomUUID(), randomUUID()];
  await d.insert(schema.calls).values([
    { id: video, conversationId, kind: 'video' }, { id: voice, conversationId, kind: 'voice' }
  ]);
  await d.insert(schema.callParticipants).values([
    { callId: video, userId: a, joinedAt: prev, leftAt: start, relaySeconds: 60 },
    { callId: video, userId: b, relaySeconds: 60 },
    { callId: voice, userId: a, joinedAt: start, leftAt: now, relaySeconds: 40 },
    { callId: voice, userId: b, joinedAt: prev, leftAt: prev, relaySeconds: 800 }
  ]);
  await d.insert(schema.aiGlobalUsage).values([
    { usageDay: quotaDay(now), capability: 'turn', units: 8 },
    { usageDay: quotaDay(prev), capability: 'turn', units: 20 }
  ]);

  const response = await server.inject({ url: '/admin/v1/stats', headers: { authorization: 'owner' } });
  assert.equal(response.statusCode, 200, response.body);
  assert.doesNotMatch(response.body, /private-|tokenHash|blobKey|userId/);
  const stats = AdminStatsSchema.parse(response.json());
  assert.deepEqual(stats.placement, { started: 3, completed: 2, levels: [0, 1, 0, 0, 0, 0], unknownLevel: 1 });
  assert.deepEqual(stats.diligence, { invited: 0, accepted: 1, completedRuns: 1 });
  assert.deepEqual(stats.challenges, { rounds: 1, completed: 1, expired: 1 });
  assert.deepEqual(stats.events, {
    registrations: 2, completed: 1,
    byState: { draft: 1, pending: 0, approved: 1, scheduled: 1, live: 1, finalized: 1, cancelled: 1 }
  });
  assert.deepEqual(stats.turn, { month: '2026-12', relaySeconds: 100, estimatedGb: 0.008, budgetGb: 0.01 });
  assert.deepEqual(stats.sessions, { total: 2, unlinked: 1, google: 1, password: 1, email: 0 });
  assert.deepEqual(stats.accounts7d, {
    guestsCreated: 0, registrations: 0, passwordSignIns: 1, passwordSignInFailures: 1,
    recoverySuccesses: 1, recoveryFailures: 0, googleIdentitiesUsed: 1, emailCodesSent: 0,
    emailCodeFailures: 0, emailLinks: 1, emailPasswordResets: 0, emailPasswordResetFailures: 1, exports: 1,
    deletionRequests: 1, immediateDeletions: 1, restoreRequests: 1
  });
  assert.deepEqual(stats.friends, {
    requests7d: 1, accepted7d: 1, declined7d: 1, activeInviteCodes: 0,
    inviteCodesCreated7d: 0, inviteCodesAccepted7d: 1,
    weekStart: '2026-11-30', activeWeeklyGoals: 1, completedWeeklyGoals: 1
  });
  assert.deepEqual(stats.challengePool, { releaseVersion: 2, eligibleWords: 1 });
  assert.deepEqual(stats.storage, {
    chat: { usedBytes: 100, limitBytes: 1048576 },
    feedback: { usedBytes: 900000, limitBytes: 1048576 },
    content: { usedBytes: null, limitBytes: 2097152 }
  });
  assert.deepEqual(stats.warnings.map((w) => [w.metric, w.thresholdPct]), [['aiTurns', 80], ['turn', 70], ['feedback', 80]]);
});
