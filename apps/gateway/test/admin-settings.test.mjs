import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import WebSocket from 'ws';
import { schema } from '../dist/db/client.js';
import { loadConfig } from '../dist/config.js';
import { RuntimeSettings, runtimeCeilings } from '../dist/services/admin/runtimeSettings.js';
import { bearer, createAdmin, enrollFully, makeAdminApp, registerUser } from './admin-helpers.mjs';

const imageBase64 = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]).toString('base64');
const liveBody = { persona: 'be_cu_tit', dialect: 'north', level: 1, explanationLanguage: 'vi', video: false };
const chatAnswer = { reply: 'Chào bạn!', correction: null, blocks: [], completedTasks: [], newWords: [] };

function audioRequest() {
  const boundary = 'test-audio';
  const wav = Buffer.alloc(44 + 3200);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24);
  wav.writeUInt32LE(32000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  return {
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([
      Buffer.from(`--${boundary}\r\ncontent-disposition: form-data; name="audio"; filename="a.wav"\r\ncontent-type: audio/wav\r\n\r\n`),
      wav, Buffer.from(`\r\n--${boundary}--\r\n`)
    ])
  };
}

function websocketStatus(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { handshakeTimeout: 5_000 });
    ws.once('error', reject);
    ws.once('open', () => {
      ws.once('close', () => resolve(101));
      ws.close();
    });
    ws.once('unexpected-response', (_req, response) => {
      resolve(response.statusCode);
      response.destroy();
      ws.terminate();
    });
  });
}

test('owner settings affect each learner feature and quota at runtime', { timeout: 90_000 }, async (t) => {
  let providerCalls = 0;
  const ctx = await makeAdminApp({
    CHAT_ENABLED: 'true', PRIVATE_EVENTS_ENABLED: 'true', FRIEND_CHALLENGES_ENABLED: 'true', DILIGENCE_ENABLED: 'true',
    LIVE_CALL_ENABLED: 'true', GEMINI_API_KEY: 'AIzaLIVE_TEST_KEY_0123456789abcdef', RATE_LIMIT_PER_MINUTE: '1000'
  }, {
    chatEligibility: async () => ({ ok: true }),
    push: { provider: { name: 'fake-push', async send() { return { invalid: [] }; } } },
    llm: { name: 'fake-llm', async generateJson() { providerCalls++; return { json: chatAnswer, tokens: 10 }; } },
    vision: { name: 'fake-vision', async generateJson() { providerCalls++; return { json: { items: [{ vi: 'cốc', en: 'cup' }] }, tokens: 10 }; } },
    stt: { name: 'fake-stt', async transcribe() { providerCalls++; return { text: 'xin chào', confidence: 0.9 }; } },
    live: { name: 'fake-live', async mint() { return { token: 'test-token', model: 'gemini-4-live', url: 'wss://example.test/live' }; } }
  });
  t.after(() => ctx.close());

  await createAdmin(ctx, 'chu.app');
  await createAdmin(ctx, 'nv.support', 'support');
  const { accessToken: owner } = await enrollFully(ctx, 'chu.app');
  const { accessToken: support } = await enrollFully(ctx, 'nv.support');
  const learner = await registerUser(ctx, 'ban.hoc');
  const req = (method, url, token, payload, headers = {}) =>
    ctx.app.inject({ method, url, payload, headers: { ...(token ? bearer(token) : {}), ...headers } });
  const get = (token) => req('GET', '/admin/v1/settings', token);
  const put = (patch, token = owner) => req('PUT', '/admin/v1/settings', token, patch);
  const send = (method, url, payload, headers) => req(method, url, learner.appAccessToken, payload, headers);
  const update = async (patch) => {
    const response = await put(patch);
    assert.equal(response.statusCode, 200, response.body);
    return response.json();
  };
  const check = async (pending, status, error) => {
    const response = await pending;
    assert.equal(response.statusCode, status, response.body);
    if (error) assert.equal(response.json().error, error);
    return response;
  };

  await t.test('authorization, validation and audit transaction', async () => {
    await check(get(), 401);
    await check(put({ chat: false }, ''), 401);
    await check(get(learner.appAccessToken), 401);
    await check(get(support), 403);
    await check(put({ chat: false }, support), 403);
    const { ceilings } = (await check(get(owner), 200)).json();
    assert.equal(Object.keys(ceilings).length, 13);
    for (const patch of [{ unknown: false }, { chat: true }, { LIVE_MAX_CALL_SECONDS: -1 },
      { LIVE_MAX_CALL_SECONDS: ceilings.LIVE_MAX_CALL_SECONDS + 1 }, { GLOBAL_MAX_TURNS_PER_DAY: '1' }]) {
      await check(put(patch), 400, 'invalid_request');
    }

    const d = await ctx.db();
    await d.execute(sql`alter table admin_audit_log add constraint reject_test_settings check (action <> 'settings.update')`);
    try {
      await check(put({ chat: false }), 500);
      assert.deepEqual((await check(get(owner), 200)).json().overrides, {});
    } finally {
      await d.execute(sql`alter table admin_audit_log drop constraint reject_test_settings`);
    }
    await update({ chat: false });
    const audit = (await check(req('GET', '/admin/v1/audit', owner), 200)).json().items;
    assert.deepEqual(audit.filter(({ action }) => action === 'settings.update').map(({ meta }) => meta), [{ chat: false }]);
    assert.equal((await update({ chat: null })).effective.chat, true);
    await Promise.all([update({ push: false }), update({ diligence: false })]);
    assert.deepEqual((await check(get(owner), 200)).json().overrides, { push: false, diligence: false });
    await update({ push: null, diligence: null });
  });

  await t.test('feature switches, metrics, call start and WebSocket upgrade', async () => {
    await check(send('PUT', '/v1/friends/profile', { displayName: 'Bạn Học' }), 200);
    await check(send('PUT', '/v1/chat/handle', { handle: 'banhoc' }), 200);
    const address = await ctx.app.listen({ port: 0, host: '127.0.0.1' });
    const wsUrl = address.replace(/^http/, 'ws') + '/ws';
    const rows = [
      ['privateEvents', 'GET', '/v1/private-events', 200, 404],
      ['friendChallenges', 'GET', '/v1/friend-challenges', 200, 404],
      ['diligence', 'POST', '/v1/diligence/xp/start', 400, 404],
      ['push', 'POST', '/v1/chat/push-capability', 204, 503, 'provider_unavailable'],
      ['liveCall', 'POST', '/v1/live/session', 403, 404, 'live_disabled'],
      ['chat', 'GET', '/v1/chat/conversations', 200, 404, 'chat_disabled']
    ];
    assert.equal(await websocketStatus(wsUrl), 101);
    for (const [key, method, url, before, after, error] of rows) {
      const payload = method === 'POST' && key !== 'push' ? {} : undefined;
      await check(send(method, url, payload), before);
      assert.equal((await update({ [key]: false })).effective[key], false);
      await check(send(method, url, payload), after, error);
      const metrics = (await check(req('GET', '/admin/v1/metrics', owner), 200)).json();
      assert.equal(metrics.features.find((feature) => feature.key === key).on, false);
      if (key === 'chat') {
        await check(send('POST', '/v1/calls', {}), 404, 'chat_disabled');
        assert.equal(await websocketStatus(wsUrl), 404);
        for (const dependent of ['privateEvents', 'friendChallenges', 'diligence', 'push']) {
          assert.equal(metrics.features.find((feature) => feature.key === dependent).on, false);
        }
      }
      await update({ [key]: null });
      await check(send(method, url, payload), before);
    }

    // Tạm tắt chat: vẫn báo cáo lạm dụng và vẫn từ chối/rời được cuộc gọi qua HTTP.
    const peer = await registerUser(ctx, 'ban.hai');
    const sendPeer = (method, url, payload) => req(method, url, peer.appAccessToken, payload);
    await check(sendPeer('PUT', '/v1/friends/profile', { displayName: 'Bạn Hai' }), 200);
    await check(sendPeer('PUT', '/v1/chat/handle', { handle: 'banhai' }), 200);
    const [userA, userB] = learner.userId < peer.userId ? [learner.userId, peer.userId] : [peer.userId, learner.userId];
    const [friendship] = await (await ctx.db()).insert(schema.friendships).values({ userA, userB }).returning({ id: schema.friendships.id });
    const cid = (await check(send('POST', '/v1/chat/conversations', { peerFriendshipId: friendship.id }), 200)).json().id;
    const msg = (await check(sendPeer('POST', `/v1/chat/conversations/${cid}/messages`, {
      clientMsgId: randomUUID(), kind: 'text', body: 'tin báo cáo',
    }), 200)).json();
    const call1 = (await check(send('POST', '/v1/calls', { conversationId: cid, kind: 'voice' }), 200)).json().callId;

    await update({ chat: false });
    await check(send('GET', `/v1/calls/${call1}/ice`), 404, 'chat_disabled');
    await check(sendPeer('POST', `/v1/calls/${call1}/join`), 404, 'chat_disabled');
    await check(send('POST', '/v1/chat/reports', {
      conversationId: cid, messageId: msg.id, reportedUserId: peer.userId, reason: 'spam',
    }), 200);
    await check(sendPeer('POST', `/v1/calls/${call1}/decline`), 204);

    await update({ chat: null });
    const call2 = (await check(send('POST', '/v1/calls', { conversationId: cid, kind: 'voice' }), 200)).json().callId;
    await update({ chat: false });
    await check(send('POST', `/v1/calls/${call2}/leave`), 204);
    await update({ chat: null });
  });

  await t.test('global provider quotas can be reduced to zero without invoking providers', async () => {
    const turn = () => send('POST', '/v1/chat/turn', { sessionId: randomUUID(), userText: 'xin chào' }, { accept: 'application/json' });
    const vision = () => send('POST', '/v1/vision/label', { imageBase64 });
    const speech = () => {
      const { headers, payload } = audioRequest();
      return send('POST', '/v1/speech/transcribe', payload, headers);
    };
    for (const [key, capability, run] of [
      ['GLOBAL_MAX_TURNS_PER_DAY', 'turn', turn], ['GLOBAL_MAX_LLM_TOKENS_PER_DAY', 'llm', turn],
      ['GLOBAL_MAX_STT_SECONDS_PER_DAY', 'stt', speech], ['GLOBAL_MAX_VISION_PER_DAY', 'vision', vision]
    ]) {
      await check(run(), 200);
      await update({ [key]: 0 });
      const callsBefore = providerCalls;
      const blocked = (await check(run(), 429, 'quota_exceeded')).json();
      assert.equal(blocked.capability, capability);
      assert.equal(blocked.scope, 'global');
      assert.equal(providerCalls, callsBefore);
      await update({ [key]: null });
      await check(run(), 200);
    }
  });

  await t.test('Live reservation observes its per-call, daily and global caps', async () => {
    await check(send('POST', '/v1/sync', { events: [
      { clientEventId: randomUUID(), at: ctx.clock().toISOString(), type: 'consent.grant', key: 'live', version: '1' }
    ] }), 200);
    const start = () => send('POST', '/v1/live/session', liveBody);
    const startAndEnd = async (maxSeconds) => {
      const session = (await check(start(), 200)).json();
      assert.equal(session.maxSeconds, maxSeconds);
      await check(send('POST', `/v1/live/session/${session.sessionId}/end`), 200);
    };
    await startAndEnd(300);
    await update({ LIVE_MAX_CALL_SECONDS: 90 });
    assert.equal((await check(send('GET', '/v1/live/status'), 200)).json().maxCallSeconds, 90);
    await startAndEnd(90);
    await update({ LIVE_MAX_CALL_SECONDS: null, LIVE_MAX_SECONDS_PER_DAY: 0 });
    assert.equal((await check(send('GET', '/v1/live/status'), 200)).json().remainingSeconds, 0);
    await check(start(), 429, 'quota_exceeded');
    await update({ LIVE_MAX_SECONDS_PER_DAY: null, GLOBAL_MAX_LIVE_SECONDS_PER_DAY: 0 });
    assert.equal((await check(start(), 429, 'quota_exceeded')).json().scope, 'global');
    await update({ GLOBAL_MAX_LIVE_SECONDS_PER_DAY: null });
    await startAndEnd(300);
  });
});

test('runtime cache expires, keeps its last good read on DB failure, and caps stored values against env', async () => {
  let now = 0;
  let reads = 0;
  let warnings = 0;
  let fails = false;
  let overrides = { chat: false, LIVE_MAX_CALL_SECONDS: 600 };
  const db = {
    async get() {
      reads++;
      if (fails) throw new Error('temporary DB failure');
      return { select: () => ({ from: async () => [{ overrides }] }) };
    }
  };
  const config = loadConfig({ NODE_ENV: 'test', LIVE_MAX_CALL_SECONDS: '120' });
  const settings = new RuntimeSettings(db, runtimeCeilings(config, false, false), () => warnings++, () => now);
  assert.equal(settings.invalidKey({ liveCall: false }), 'liveCall');
  assert.equal(settings.invalidKey({ push: false }), 'push');
  assert.equal((await settings.read()).effective.LIVE_MAX_CALL_SECONDS, 120);
  assert.equal(await settings.enabled('chat'), false);
  assert.equal(reads, 1);
  now += 30_001;
  fails = true;
  assert.equal(await settings.enabled('chat'), false);
  assert.equal(warnings, 1);
  assert.equal(reads, 2);
  fails = false;
  overrides = {};
  now += 30_001;
  assert.equal(await settings.enabled('chat'), true);
  assert.equal(reads, 3);
});
