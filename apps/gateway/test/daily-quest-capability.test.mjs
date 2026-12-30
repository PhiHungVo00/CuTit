import test from 'node:test';
import assert from 'node:assert/strict';
import { count, eq, sql } from 'drizzle-orm';
import { AdminFeatureKeySchema, AdminMetricsSchema, AdminSettingsSchema, AppCapabilitiesResponseSchema } from '@vietlearning/contracts/api';
import { schema } from '../dist/db/client.js';
import { RuntimeSettings, runtimeCeilings } from '../dist/services/admin/runtimeSettings.js';
import { loadConfig } from '../dist/config.js';
import { testDbProvider } from './helpers.mjs';
import { bearer, createAdmin, enrollFully, makeAdminApp } from './admin-helpers.mjs';

const capabilityPath = '/v1/app/capabilities';

test('capability does not turn an unverified or expired database snapshot into a default ON result', async () => {
  let now = 0, unavailable = true, overrides = {}, reads = 0;
  const db = { get: async () => {
    reads++;
    if (unavailable) throw new Error('synthetic DB unavailable');
    return { select: () => ({ from: async () => [{ overrides }] }) };
  } };
  const ceilings = runtimeCeilings(loadConfig({ NODE_ENV: 'test', CHAT_ENABLED: 'false' }), false, false, false, false);
  const settings = new RuntimeSettings(db, ceilings, () => {}, () => now);
  assert.equal(await settings.dailyQuestAvailability(), undefined);
  assert.equal(await settings.dailyQuestAvailability(), undefined);
  assert.equal(reads, 1, 'failed reads have the same bounded retry interval');
  unavailable = false;
  now += 15_001;
  assert.deepEqual(await Promise.all([settings.dailyQuestAvailability(), settings.dailyQuestAvailability()]), [true, true]);
  assert.equal(reads, 2, 'parallel capability readers share one DB read');
  overrides = { dailyQuest: false };
  now += 15_001;
  assert.equal(await settings.dailyQuestAvailability(), false);
  unavailable = true;
  now += 15_001;
  assert.equal(await settings.dailyQuestAvailability(), undefined, 'expired verified OFF is unknown after a failed refresh');
  now += 15_001;
  unavailable = false;
  assert.equal(await settings.dailyQuestAvailability(), false, 'verified OFF recovers when database returns');
});

test('public capability follows audited owner OFF/reset, refuses support, creates no learner or session, and never exposes stale status on DB failure', { timeout: 90_000 }, async t => {
  const inner = testDbProvider();
  const ctx = await makeAdminApp({ CHAT_ENABLED: 'false', TTS_PROVIDER: 'none', CONTENT_TTS_PROVIDER: 'none',
    CONTENT_AI_IMPORT_ENABLED: 'false', PUSH_PROVIDER: 'none', APP_VERSION_RATE_LIMIT_PER_MINUTE: '20',
    ADMIN_API_RATE_LIMIT_PER_MINUTE: '1000' }, { dbp: inner, llm: null, vision: null, stt: null, tts: null, identity: null });
  t.after(() => ctx.close());
  await ctx.app.contentReady;
  const d = await inner.get();
  const counts = async () => Promise.all([schema.users, schema.sessions, schema.refreshTokens].map(async table =>
    (await d.select({ n: count() }).from(table))[0].n));
  const before = await counts();
  assert.deepEqual(before, [0, 0, 0]);
  const get = () => ctx.app.inject({ method: 'GET', url: capabilityPath });
  const verify = async value => {
    const res = await get();
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.headers['set-cookie'], undefined);
    assert.deepEqual(AppCapabilitiesResponseSchema.parse(res.json()), { dailyQuest: value });
    assert.deepEqual(res.json(), { dailyQuest: value }, 'only one non-sensitive boolean');
  };
  await verify(true);
  const ownerA = await createAdmin(ctx, 'owner.daily.a');
  const ownerB = await createAdmin(ctx, 'owner.daily.b');
  await createAdmin(ctx, 'support.daily', 'support');
  const { accessToken: a } = await enrollFully(ctx, ownerA.username);
  const { accessToken: b } = await enrollFully(ctx, ownerB.username);
  const { accessToken: s } = await enrollFully(ctx, 'support.daily');
  const admin = (method, payload, token) => ctx.app.inject({ method, url: '/admin/v1/settings', payload,
    headers: token ? bearer(token) : {} });
  const initial = await admin('GET', undefined, a);
  assert.equal(initial.statusCode, 200, initial.body);
  assert.equal(initial.json().ceilings.dailyQuest, true);
  assert.equal(initial.json().effective.dailyQuest, true);
  assert.equal(initial.json().effective.chat, false);
  assert.equal((await admin('PUT', { dailyQuest: false }, undefined)).statusCode, 401);
  assert.equal((await admin('PUT', { dailyQuest: false }, s)).statusCode, 403);
  assert.equal((await admin('PUT', { dailyQuest: true }, a)).statusCode, 400, 'restore default by null only');
  const off = await admin('PUT', { dailyQuest: false }, a);
  assert.equal(off.statusCode, 200, off.body);
  assert.equal(off.json().effective.dailyQuest, false);
  assert.equal(off.json().overrides.dailyQuest, false);
  await verify(false);
  assert.equal((await admin('GET', undefined, b)).json().effective.dailyQuest, false);
  // Emulate the previous admin decoder by removing the only added optional field.
  const oldSettings = AdminSettingsSchema.extend({
    ceilings: AdminSettingsSchema.shape.ceilings.omit({ dailyQuest: true }),
    effective: AdminSettingsSchema.shape.effective.omit({ dailyQuest: true }),
    overrides: AdminSettingsSchema.shape.overrides.omit({ dailyQuest: true })
  });
  assert.equal(oldSettings.safeParse(off.json()).success, true);
  const metrics = await ctx.app.inject({ method: 'GET', url: '/admin/v1/metrics', headers: bearer(a) });
  assert.equal(metrics.statusCode, 200, metrics.body);
  const oldMetrics = AdminMetricsSchema.extend({ features: AdminMetricsSchema.shape.features.element.extend({ key: AdminFeatureKeySchema.exclude(['dailyQuest']) }).array() });
  assert.equal(oldMetrics.safeParse(metrics.json()).success, true, 'legacy metrics enum remains compatible');
  assert.equal(metrics.json().features.some(feature => feature.key === 'dailyQuest'), false, 'no quest telemetry invented');
  ctx.advance(16_000);
  // In this isolated, freshly migrated test database only, make the settings
  // SELECT really fail. Reversibly rename the table instead of mocking a response.
  await d.execute(sql`alter table admin_runtime_settings rename to test_unavailable_admin_runtime_settings`);
  try {
    const failure = await get();
    assert.equal(failure.statusCode, 503, failure.body);
    assert.equal(failure.headers['cache-control'], 'no-store');
    assert.deepEqual(failure.json(), { error: 'app_capabilities_unavailable' });
    const cachedFailure = await get();
    assert.equal(cachedFailure.statusCode, 503);
  } finally {
    await d.execute(sql`alter table test_unavailable_admin_runtime_settings rename to admin_runtime_settings`);
  }
  ctx.advance(16_000);
  await verify(false);
  const reset = await admin('PUT', { dailyQuest: null }, b);
  assert.equal(reset.statusCode, 200, reset.body);
  assert.equal(reset.json().effective.dailyQuest, true);
  assert.equal(reset.json().overrides.dailyQuest, undefined);
  await verify(true);
  const audit = await d.select({ actor: schema.adminAuditLog.actorUserId, meta: schema.adminAuditLog.meta }).from(schema.adminAuditLog)
    .where(eq(schema.adminAuditLog.action, 'settings.update'));
  assert.deepEqual(audit.filter(row => Object.hasOwn(row.meta, 'dailyQuest')).map(row => `${row.actor}:${row.meta.dailyQuest}`).sort(),
    [`${ownerA.userId}:false`, `${ownerB.userId}:null`].sort());
  assert.deepEqual(await counts(), before, 'public read and admin toggle never create learner or account session');
  let limited = false;
  for (let i = 0; i < 25; i++) {
    const response = await get();
    if (response.statusCode === 429) { limited = true; break; }
    assert.equal(response.statusCode, 200);
  }
  assert.equal(limited, true, 'same public IP rate limit as version route');
  assert.deepEqual(await counts(), before);
});
