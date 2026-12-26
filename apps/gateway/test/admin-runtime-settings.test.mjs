import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../dist/config.js';
import { InMemoryQuotaStore } from '../dist/pipeline/QuotaStore.js';
import { RequestPipeline } from '../dist/pipeline/RequestPipeline.js';
import { RuntimeSettings, runtimeCeilings } from '../dist/services/admin/runtimeSettings.js';

function setup(overrides) {
  const config = loadConfig({
    NODE_ENV: 'test',
    CHAT_ENABLED: 'true',
    MAX_CHAT_TURNS_PER_DAY: '10',
    CALL_MAX_PARTICIPANTS: '5'
  });
  const db = {
    get: async () => ({
      select: () => ({ from: async () => [{ overrides }] })
    })
  };
  let warnings = 0;
  const ceilings = runtimeCeilings(config, true, true, true, true);
  const settings = new RuntimeSettings(db, ceilings, () => { warnings++; }, Date.now, undefined, true);
  return { config, settings, db, get warnings() { return warnings; } };
}

test('áp dụng khóa đã biết dù DB có khóa tương lai, giới hạn dưới trần và chỉ trả boolean nhà cung cấp', async () => {
  const ctx = setup({
    chat: false,
    googleSignIn: false,
    futureFeature: false,
    CALL_MAX_PARTICIPANTS: 6,
    GUEST_QUOTA_FACTOR: 0.25
  });
  assert.equal(ctx.settings.invalidKey({ CALL_MAX_PARTICIPANTS: 5 }), 'CALL_MAX_PARTICIPANTS');
  assert.equal(ctx.settings.invalidKey({ CALL_MAX_PARTICIPANTS: 3 }), undefined);
  const { effective, overrides, providers } = await ctx.settings.read();
  const expected = {
    chat: false, friendCalls: false, callPush: false, messagePush: false,
    chatImages: false, chatVoice: false, googleSignIn: false,
    CALL_MAX_PARTICIPANTS: 5, GUEST_QUOTA_FACTOR: 0.25
  };
  for (const [key, value] of Object.entries(expected)) assert.equal(effective[key], value, key);
  assert.equal(Object.hasOwn(overrides, 'futureFeature'), false);
  assert.deepEqual(providers, { mailConfigured: true, googleConfigured: true });
  assert.equal(ctx.warnings, 0);
});

test('thi hành trần lượt và trần phiên live bằng 0 ngay tại pipeline', async () => {
  const { settings, config, db } = setup({ MAX_CHAT_TURNS_PER_DAY: 1, LIVE_MAX_SESSIONS_PER_DAY: 0 });
  const pipeline = new RequestPipeline(config, new InMemoryQuotaStore(), db, undefined, undefined, undefined, settings);
  const request = { principal: { id: 'anon:test', anonymous: true } };
  assert.equal(await pipeline.consume(request, 'turn', 1), 1);
  await assert.rejects(pipeline.consume(request, 'turn', 1), { code: 'quota_exceeded' });
  await assert.rejects(pipeline.consume(request, 'live_session', 1), { code: 'quota_exceeded' });
});
