import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../dist/config.js';
import { InMemoryGlobalQuotaStore, InMemoryQuotaStore } from '../dist/pipeline/QuotaStore.js';
import { RequestPipeline } from '../dist/pipeline/RequestPipeline.js';
import { RuntimeSettings, runtimeCeilings } from '../dist/services/admin/runtimeSettings.js';

function setup(overrides, env = {}) {
  const config = loadConfig({
    NODE_ENV: 'test',
    CHAT_ENABLED: 'true',
    MAX_CHAT_TURNS_PER_DAY: '10',
    CALL_MAX_PARTICIPANTS: '5',
    ...env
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
    chatImages: false, chatVoice: false, friendSuggestions: false, googleSignIn: false,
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

test('2F mặc định 200 lượt vision/người và chỉ cho giảm dưới trần', async () => {
  assert.equal((await setup({}).settings.read()).effective.MAX_VISION_PER_DAY, 200);
  const { settings, config, db } = setup({ MAX_VISION_PER_DAY: 1 }, { MAX_VISION_PER_DAY: '12' });
  assert.equal(settings.invalidKey({ MAX_VISION_PER_DAY: 12 }), 'MAX_VISION_PER_DAY');
  assert.equal(settings.invalidKey({ MAX_VISION_PER_DAY: 1 }), undefined);
  assert.equal((await settings.read()).ceilings.MAX_VISION_PER_DAY, 12);
  const pipeline = new RequestPipeline(config, new InMemoryQuotaStore(), db, undefined, undefined, undefined, settings);
  const req = { principal: { id: 'anon:2f', anonymous: true } };
  assert.equal(await pipeline.consume(req, 'vision', 1), 1);
  await assert.rejects(pipeline.consume(req, 'vision', 1), { code: 'quota_exceeded' });
});

test('addUsage và refundFor tôn trọng ghi đè trần chung lúc chạy; live_session tôn trọng ghi đè 0', async () => {
  const config = loadConfig({
    NODE_ENV: 'test',
    CHAT_ENABLED: 'true',
    GLOBAL_MAX_LLM_TOKENS_PER_DAY: '0',
    GLOBAL_MAX_LIVE_SECONDS_PER_DAY: '7200',
    MAX_LLM_TOKENS_PER_DAY: '10000'
  });
  let overrides = { GLOBAL_MAX_LLM_TOKENS_PER_DAY: 500 };
  const db = { get: async () => ({ select: () => ({ from: async () => [{ overrides }] }) }) };
  // Giả lập trường hợp cấu hình trần động cao hơn giá trị env tĩnh lúc khởi tạo pipeline.
  const ceilings = { ...runtimeCeilings(config, true, true, true, true), GLOBAL_MAX_LLM_TOKENS_PER_DAY: 1000 };
  let now = 0;
  const settings = new RuntimeSettings(db, ceilings, () => {}, () => now, undefined, true);
  const globalQuota = new InMemoryGlobalQuotaStore(() => new Date(now));
  const pipeline = new RequestPipeline(config, new InMemoryQuotaStore(() => new Date(now)), db, undefined, globalQuota, () => new Date(now), settings);
  const request = { principal: { id: 'anon:test', anonymous: true } };

  // config env = 0 nhưng effective = 500: reserve trừ vào trần chung, addUsage cộng phần vượt, refund hoàn lại khi chưa gọi nhà cung cấp.
  const hold = await pipeline.reserve(request, [['llm', 100]]);
  assert.equal(await globalQuota.get('llm'), 100);
  await pipeline.addUsage(request, 'llm', 50);
  assert.equal(await globalQuota.get('llm'), 150);
  await hold.refund();
  assert.equal(await globalQuota.get('llm'), 50);
  await pipeline.refundFor('anon:test', 'llm', 50, true);
  assert.equal(await globalQuota.get('llm'), 0);

  // Override live về 0 cũng chặn thẳng live_session với scope: 'global'.
  overrides = { GLOBAL_MAX_LIVE_SECONDS_PER_DAY: 0 };
  now = 20_000;
  await assert.rejects(
    pipeline.consume(request, 'live_session', 1),
    (err) => err?.code === 'quota_exceeded' && err?.details?.scope === 'global'
  );
});

test('công tắc tách riêng (liveVideo, friendVoice/VideoCalls, visionCamera/ChatImage) và trần mới chỉ hạ trong trần env', async () => {
  const ctx = setup({
    liveCall: false,
    vision: false,
    friendVoiceCalls: false,
    friendVideoCalls: false,
    GROUP_SOFT_CAP: 99999,
    CHAT_RATE_LIMIT_PER_MINUTE: 99999,
    FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: 99999,
    FEEDBACK_IP_PER_HOUR: 99999,
    MAIL_RESET_RESERVE_RATIO: 0.9,
    AUTH_RATE_LIMIT_PER_MINUTE: 99999
  }, { AUTH_RATE_LIMIT_PER_MINUTE: '20' });
  const { effective, ceilings } = await ctx.settings.read();
  assert.equal(effective.liveVideo, false);
  assert.equal(effective.visionCamera, false);
  assert.equal(effective.visionChatImage, false);
  assert.equal(effective.friendCalls, false);
  assert.equal(effective.callPush, false);
  assert.equal(effective.GROUP_SOFT_CAP, ceilings.GROUP_SOFT_CAP);
  assert.equal(effective.CHAT_RATE_LIMIT_PER_MINUTE, ceilings.CHAT_RATE_LIMIT_PER_MINUTE);
  assert.equal(effective.FRIEND_INVITE_RATE_LIMIT_PER_MINUTE, ceilings.FRIEND_INVITE_RATE_LIMIT_PER_MINUTE);
  assert.equal(effective.FEEDBACK_IP_PER_HOUR, ceilings.FEEDBACK_IP_PER_HOUR);
  assert.equal(effective.MAIL_RESET_RESERVE_RATIO, ceilings.MAIL_RESET_RESERVE_RATIO);
  assert.equal(effective.AUTH_RATE_LIMIT_PER_MINUTE, ceilings.AUTH_RATE_LIMIT_PER_MINUTE);

  assert.equal(ctx.settings.invalidKey({ GROUP_SOFT_CAP: ceilings.GROUP_SOFT_CAP }), 'GROUP_SOFT_CAP');
  assert.equal(ctx.settings.invalidKey({ GROUP_SOFT_CAP: 5 }), undefined);
  assert.equal(ctx.settings.invalidKey({ MAIL_RESET_RESERVE_RATIO: ceilings.MAIL_RESET_RESERVE_RATIO }), 'MAIL_RESET_RESERVE_RATIO');
  assert.equal(ctx.settings.invalidKey({ MAIL_RESET_RESERVE_RATIO: 0.1 }), undefined);
  assert.equal(ctx.settings.invalidKey({ AUTH_RATE_LIMIT_PER_MINUTE: ceilings.AUTH_RATE_LIMIT_PER_MINUTE }), 'AUTH_RATE_LIMIT_PER_MINUTE');
  assert.equal(ctx.settings.invalidKey({ AUTH_RATE_LIMIT_PER_MINUTE: 10 }), undefined);

  // Tắt một trong hai loại gọi bạn bè vẫn giữ friendCalls bật.
  const onlyVideo = setup({ friendVoiceCalls: false });
  const effVideo = (await onlyVideo.settings.read()).effective;
  assert.equal(effVideo.friendVoiceCalls, false);
  assert.equal(effVideo.friendVideoCalls, true);
  assert.equal(effVideo.friendCalls, true);
  assert.equal(effVideo.callPush, true);
});
