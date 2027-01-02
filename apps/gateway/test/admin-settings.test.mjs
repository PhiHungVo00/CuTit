import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import WebSocket from 'ws';
import { AdminFeatureKeySchema, AdminRuntimeLimitKeySchema, CHAT_LIMITS } from '@vietlearning/contracts/api';
import { schema } from '../dist/db/client.js';
import { loadConfig } from '../dist/config.js';
import { RuntimeSettings, runtimeCeilings } from '../dist/services/admin/runtimeSettings.js';
import { applyAppVersionOverrides, createAppVersionStore } from '../dist/services/appVersion/store.js';
import { buildAllowed } from '../dist/services/realtime/auth.js';
import { createBlobStore } from '../dist/services/blob/index.js';
import { runNextImport } from '../dist/jobs/contentJobs.js';
import { bearer, createAdmin, enrollFully, makeAdminApp, PW, registerUser } from './admin-helpers.mjs';

const imageBase64 = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]).toString('base64');
const liveBody = { persona: 'be_cu_tit', dialect: 'north', level: 1, explanationLanguage: 'vi', video: false };
const chatAnswer = { reply: 'Chào bạn!', correction: null, blocks: [], completedTasks: [], newWords: [] };

const appChannel = (over = {}) => ({
  latestBuild: 10,
  latestVersion: '1.2.0',
  minBuild: 2,
  minBuildEnforceAt: null,
  notes: null,
  downloadUrl: null,
  apkFile: null,
  ...over
});
const makeAppVersions = (over = {}) => ({
  web: appChannel(),
  play: appChannel({ latestBuild: 8, latestVersion: '1.1.0', minBuild: 1 }),
  apk: appChannel({ latestBuild: 8, latestVersion: '1.1.0', minBuild: 1 }),
  ...over
});

function makeWav() {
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
  return wav;
}

function audioRequest(fields = {}) {
  const boundary = 'test-audio';
  const wav = makeWav();
  const fieldParts = Object.entries(fields).map(([name, value]) =>
    Buffer.from(`--${boundary}\r\ncontent-disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`)
  );
  return {
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([
      ...fieldParts,
      Buffer.from(`--${boundary}\r\ncontent-disposition: form-data; name="audio"; filename="a.wav"\r\ncontent-type: audio/wav\r\n\r\n`),
      wav, Buffer.from(`\r\n--${boundary}--\r\n`)
    ])
  };
}

function fileUploadRequest(filename, bytes, contentType = 'application/octet-stream') {
  const boundary = 'test-import-settings';
  return {
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([
      Buffer.from(`--${boundary}\r\ncontent-disposition: form-data; name="file"; filename="${filename}"\r\ncontent-type: ${contentType}\r\n\r\n`),
      bytes, Buffer.from(`\r\n--${boundary}--\r\n`)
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
  const tempDir = mkdtempSync(join(tmpdir(), 'admin-settings-'));
  const appVersionsFile = join(tempDir, 'app-versions.json');
  const blobDir = join(tempDir, 'blobs');
  const ttsDir = join(tempDir, 'tts');
  const farFuture = new Date(Date.now() + 24 * 3_600_000).toISOString();
  writeFileSync(appVersionsFile, JSON.stringify(makeAppVersions({
    web: appChannel({
      latestBuild: 10,
      latestVersion: '1.2.0',
      minBuild: 2,
      minBuildEnforceAt: farFuture,
      notes: { vi: 'Ghi chú gốc', en: 'Original note' }
    })
  })));
  let providerCalls = 0;
  let ttsCalls = 0;
  const ctx = await makeAdminApp({
    CHAT_ENABLED: 'true',
    PRIVATE_EVENTS_ENABLED: 'true',
    PRIVATE_EVENT_SHARING_ENABLED: 'true',
    FRIEND_CHALLENGES_ENABLED: 'true',
    DILIGENCE_ENABLED: 'true',
    LIVE_CALL_ENABLED: 'true',
    CONTENT_AI_IMPORT_ENABLED: 'true',
    GEMINI_API_KEY: 'AIzaLIVE_TEST_KEY_0123456789abcdef',
    RATE_LIMIT_PER_MINUTE: '1000',
    ADMIN_API_RATE_LIMIT_PER_MINUTE: '1000',
    APP_VERSIONS_FILE: appVersionsFile,
    APP_VERSIONS_TTL_MS: '0',
    BLOB_DIR: blobDir,
    TTS_AUDIO_DIR: ttsDir
  }, {
    chatEligibility: async () => ({ ok: true }),
    identity: { name: 'fake-google', async verify() { assert.fail('Không xác minh token trong bài kiểm tra cấu hình'); } },
    push: { provider: { name: 'fake-push', async send() { return { invalid: [] }; } } },
    llm: { name: 'fake-llm', async generateJson() { providerCalls++; return { json: chatAnswer, tokens: 10 }; } },
    vision: { name: 'fake-vision', async generateJson() { providerCalls++; return { json: { items: [{ vi: 'cốc', en: 'cup' }] }, tokens: 10 }; } },
    stt: { name: 'fake-stt', async transcribe() { providerCalls++; return { text: 'xin chào', confidence: 0.9 }; } },
    tts: { name: 'fake-tts', model: 'fake-model', voice: 'fake-voice', promptVersion: 'v1', async synthesize() { ttsCalls++; return { wav: makeWav() }; } },
    live: { name: 'fake-live', async mint() { return { token: 'test-token', model: 'gemini-4-live', url: 'wss://example.test/live' }; } }
  });
  t.after(async () => {
    await ctx.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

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
    assert.deepEqual(Object.keys(ceilings).sort(), [
      ...AdminFeatureKeySchema.options, ...AdminRuntimeLimitKeySchema.options
    ].sort());
    assert.deepEqual((await check(get(owner), 200)).json().providers, {
      mailConfigured: false, googleConfigured: true, tutorConfigured: true, visionConfigured: true,
      sttConfigured: true, sttConsent4Configured: false, learnerTtsConfigured: true, contentTtsConfigured: true,
      liveConfigured: true, pushConfigured: true, turnConfigured: false, aiImportConfigured: true
    });
    assert.equal('mail' in ceilings, false);
    assert.equal('otp' in ceilings, false);
    for (const patch of [{ unknown: false }, { mail: false }, { otp: false }, { chat: true }, { tutor: true },
      { LIVE_MAX_CALL_SECONDS: -1 }, { LIVE_MAX_CALL_SECONDS: ceilings.LIVE_MAX_CALL_SECONDS + 1 },
      { GLOBAL_MAX_TURNS_PER_DAY: '1' },
      { CHAT_WAVEFORM_MAX: 32 }, { CHAT_IMAGE_MAX_EDGE: 640 },
      { CHAT_PAGE_MAX: 39 }, { CHAT_BAD_HANDLE_LOOKUPS_PER_HOUR: 0 }, { CHAT_REPORTS_PER_DAY: 0 },
      { CHAT_IMAGE_BYTES: CHAT_LIMITS.imageBytes - 1 }, { CHAT_VOICE_BYTES: CHAT_LIMITS.voiceBytes - 1 },
      { CHAT_VOICE_MS: CHAT_LIMITS.voiceMs - 1 }, { CHAT_REPORT_NOTE_MAX: CHAT_LIMITS.reportNoteMax - 1 },
      { CHAT_REPORT_NOTE_MAX: CHAT_LIMITS.reportNoteMax }]) {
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
    assert.equal((await update({ CHAT_PAGE_MAX: 40 })).effective.CHAT_PAGE_MAX, 40);
    assert.equal((await update({ CHAT_PAGE_MAX: null })).effective.CHAT_PAGE_MAX, CHAT_LIMITS.pageMax);
    await check(req('GET', '/v1/auth/nonce'), 200);
    await update({ googleSignIn: false });
    await check(req('GET', '/v1/auth/nonce'), 503, 'provider_unavailable');
    assert.equal((await check(get(owner), 200)).json().providers.googleConfigured, true);
    await update({ googleSignIn: null });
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
      if (key === 'privateEvents') {
        assert.equal(metrics.features.find((feature) => feature.key === 'privateEventSharing').on, false);
      }
      if (key === 'chat') {
        await check(send('GET', '/v1/chat/blocks'), 200); // #608: tạm tắt chat vẫn xem và bỏ chặn được
        await check(send('POST', '/v1/calls', {}), 404, 'chat_disabled');
        assert.equal(await websocketStatus(wsUrl), 404);
        for (const dependent of ['privateEvents', 'privateEventSharing', 'friendChallenges', 'diligence', 'push']) {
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

  await t.test('emergency kill switches: tutor, stt, tts, vision, aiImport, privateEventSharing', async () => {
    const turnJson = () => send('POST', '/v1/chat/turn', { sessionId: randomUUID(), userText: 'xin chào' }, { accept: 'application/json' });
    const turnSse = () => send('POST', '/v1/chat/turn', { sessionId: randomUUID(), userText: 'xin chào' }, { accept: 'text/event-stream' });
    const turnPhoto = () => send('POST', '/v1/chat/turn', { sessionId: randomUUID(), userText: 'đây là gì', imageBase64 }, { accept: 'application/json' });
    const summarize = () => send('POST', '/v1/chat/summarize', { sessionId: randomUUID(), history: [{ role: 'user', text: 'chào' }] });
    const transcribe = () => {
      const { headers, payload } = audioRequest();
      return send('POST', '/v1/speech/transcribe', payload, headers);
    };
    const assess = () => {
      const { headers, payload } = audioRequest({ expectedText: 'xin chào' });
      return send('POST', '/v1/speech/assess', payload, headers);
    };
    const synth = () => send('POST', '/v1/speech/synthesize', { text: 'xin chào', dialect: 'north' });
    const adminSynth = () => req('POST', '/admin/v1/content/audio/synthesize', owner, { text: 'xin chào', dialect: 'north' });
    const vision = () => send('POST', '/v1/vision/label', { imageBase64 });

    // tutor
    await check(turnJson(), 200);
    await update({ tutor: false });
    let callsBefore = providerCalls;
    await check(turnJson(), 503, 'tutor_disabled');
    await check(turnSse(), 503, 'tutor_disabled');
    await check(summarize(), 503, 'tutor_disabled');
    assert.equal(providerCalls, callsBefore);
    await update({ tutor: null });
    await check(turnJson(), 200);

    // stt
    await check(transcribe(), 200);
    await update({ stt: false });
    callsBefore = providerCalls;
    await check(transcribe(), 503, 'stt_disabled');
    await check(assess(), 503, 'stt_disabled');
    assert.equal(providerCalls, callsBefore);
    await update({ stt: null });
    await check(transcribe(), 200);

    // tts (learner falls back to device voice on 503 tts_provider_not_configured; admin gets 503 tts_disabled)
    await check(synth(), 200);
    await update({ tts: false });
    const ttsBefore = ttsCalls;
    await check(synth(), 503, 'tts_provider_not_configured');
    await check(adminSynth(), 503, 'tts_disabled');
    assert.equal(ttsCalls, ttsBefore);
    await update({ tts: null });
    await check(synth(), 200);

    // vision (blocks both /v1/vision/label and photo turns, leaves text chat working)
    await check(vision(), 200);
    await update({ vision: false });
    callsBefore = providerCalls;
    await check(vision(), 503, 'vision_disabled');
    await check(turnPhoto(), 503, 'vision_disabled');
    assert.equal(providerCalls, callsBefore);
    await check(turnJson(), 200);
    await update({ vision: null });
    await check(vision(), 200);

    // aiImport (blocks upload and queued job execution; JSON import still works)
    const uploadAi = () => {
      const { headers, payload } = fileUploadRequest('note.txt', Buffer.from('quả bơ: avocado'), 'text/plain');
      return req('POST', '/admin/v1/content/import', owner, payload, headers);
    };
    const uploadJson = () => {
      const { headers, payload } = fileUploadRequest('items.json', Buffer.from('[]'), 'application/json');
      return req('POST', '/admin/v1/content/import', owner, payload, headers);
    };
    const queuedAi = (await check(uploadAi(), 202)).json().jobId;
    await update({ aiImport: false });
    await check(uploadAi(), 503, 'ai_import_disabled');
    callsBefore = providerCalls;
    const blob = createBlobStore({ BLOB_DIR: blobDir, BLOB_PROVIDER: 'fs' });
    await runNextImport(await ctx.db(), blob, ctx.clock, undefined,
      { name: 'fake-import-llm', async generateJson() { providerCalls++; return { json: {}, tokens: 1 }; } },
      async () => false
    );
    assert.equal(providerCalls, callsBefore);
    const failedJob = (await check(req('GET', `/admin/v1/content/import/${queuedAi}`, owner), 200)).json();
    assert.equal(failedJob.status, 'failed');
    assert.equal(failedJob.error, 'ai_unavailable');
    await check(uploadJson(), 202);
    await update({ aiImport: null });
    await check(uploadAi(), 202);

    // /v1/app/version phản ánh aiPaused khi tạm tắt tutor/stt/tts/vision, không bật khi chỉ tắt tính năng khác
    const versionInfo = async () => (await check(req('GET', '/v1/app/version?channel=web&build=1'), 200)).json();
    assert.equal((await versionInfo()).aiPaused, false);
    for (const aiKey of ['tutor', 'stt', 'tts', 'vision']) {
      await update({ [aiKey]: false });
      assert.equal((await versionInfo()).aiPaused, true, `aiPaused khi tắt ${aiKey}`);
      await update({ [aiKey]: null });
      assert.equal((await versionInfo()).aiPaused, false, `aiPaused sau khi bật lại ${aiKey}`);
    }

    // maintenance: kiểm validate, lưu JSON overrides, ghi nhật ký settings.update và trả qua /v1/app/version
    const nowMs = ctx.clock().getTime();
    const startIso = new Date(nowMs - 60_000).toISOString();
    const endIso = new Date(nowMs + 3_600_000).toISOString();
    const pastStart = new Date(nowMs - 7_200_000).toISOString();
    const pastEnd = new Date(nowMs - 3_600_000).toISOString();
    for (const bad of [
      { maintenance: { enabled: true, vi: '   ', en: 'Ok', startsAt: startIso, endsAt: endIso } },
      { maintenance: { enabled: true, vi: 'Ok', en: 'a'.repeat(281), startsAt: startIso, endsAt: endIso } },
      { maintenance: { enabled: true, vi: 'Ok', en: 'Ok', startsAt: endIso, endsAt: startIso } }
    ]) {
      await check(put(bad), 400, 'invalid_request');
    }
    const maint = { enabled: true, vi: 'Bảo trì định kỳ', en: 'Scheduled maintenance', startsAt: startIso, endsAt: endIso };
    await update({ maintenance: maint });
    assert.deepEqual((await versionInfo()).maintenance, {
      message: { vi: 'Bảo trì định kỳ', en: 'Scheduled maintenance' },
      startsAt: startIso,
      endsAt: endIso
    });
    const auditAfterMaint = (await check(req('GET', '/admin/v1/audit', owner), 200)).json().items;
    assert.ok(auditAfterMaint.some(({ action, meta }) => action === 'settings.update' && meta.maintenance?.vi === 'Bảo trì định kỳ'));
    await update({ maintenance: { ...maint, enabled: false } });
    assert.equal((await versionInfo()).maintenance, null);
    await update({ maintenance: { ...maint, startsAt: pastStart, endsAt: pastEnd } });
    assert.equal((await versionInfo()).maintenance, null);
    await update({ maintenance: null });
    assert.equal((await check(get(owner), 200)).json().overrides.maintenance, undefined);

    // privateEventSharing (404 on all 6 sharing routes; V1 leaderboard list still 200)
    const eventId = randomUUID();
    await check(send('GET', '/v1/private-events/sharing'), 200);
    await update({ privateEventSharing: false });
    await check(send('GET', '/v1/private-events'), 200);
    for (const [method, url, body] of [
      ['GET', '/v1/private-events/sharing'],
      ['GET', `/v1/private-events/${eventId}/board-v2`],
      ['POST', `/v1/private-events/${eventId}/sharing`, { revision: 'a'.repeat(64), chibi: null }],
      ['GET', '/v1/private-events/sharing-v3'],
      ['GET', `/v1/private-events/${eventId}/board-v3`],
      ['POST', `/v1/private-events/${eventId}/sharing-v3`, { revision: 'a'.repeat(64), showProfile: false }]
    ]) {
      const res = await check(send(method, url, body), 404);
      assert.notEqual(res.json().error, 'event_unavailable', `${method} ${url}`);
    }
    await update({ privateEventSharing: null });
    await check(send('GET', '/v1/private-events/sharing'), 200);
  });

  await t.test('appVersions override: bounds validation, immediate 426, notes override, clamping and clearing', async () => {
    const versionOf = async (channel, build) => (await check(req('GET', `/v1/app/version?channel=${channel}&build=${build}`), 200)).json();
    const quotaWith = (channel, build) => send('GET', '/v1/quota', undefined, { 'x-app-channel': channel, 'x-app-build': String(build) });

    // Validation errors (bounds, partial notes, empty object, unauthorized)
    await check(put({ appVersions: { web: { minBuild: 5 } } }, support), 403);
    for (const bad of [
      { appVersions: {} },
      { appVersions: { web: {} } },
      { appVersions: { web: { minBuild: 1 } } }, // < file minBuild (2)
      { appVersions: { web: { minBuild: 11 } } }, // > latestBuild (10)
      { appVersions: { web: { minBuild: -1 } } },
      { appVersions: { web: { notes: { vi: 'Thiếu en' } } } },
      { appVersions: { web: { notes: { vi: '   ', en: 'Ok' } } } },
      { appVersions: { ios: { minBuild: 1 } } }
    ]) {
      await check(put(bad), 400, 'invalid_request');
    }

    // Before override: build 1 is under file minBuild (2), but grace period is in the future so /v1/quota passes
    assert.equal((await quotaWith('web', 1)).statusCode, 200);
    assert.equal((await versionOf('web', 4)).minBuild, 2);
    assert.deepEqual((await versionOf('web', 4)).notes, { vi: 'Ghi chú gốc', en: 'Original note' });

    // Force web minBuild=5 and override notes; takes effect immediately (ignores file grace period)
    const note = { vi: 'Vui lòng cập nhật khẩn', en: 'Please update now' };
    const saved = await update({ appVersions: { web: { minBuild: 5, notes: note } } });
    assert.equal(saved.appVersions.effective.web.minBuild, 5);
    assert.deepEqual(saved.appVersions.effective.web.notes, note);

    const web4 = await versionOf('web', 4);
    assert.equal(web4.minBuild, 5);
    assert.equal(web4.status, 'update_required');
    assert.deepEqual(web4.notes, note);
    assert.equal((await versionOf('play', 4)).minBuild, 1);

    const blocked = (await check(quotaWith('web', 4), 426, 'app_update_required')).json();
    assert.equal(blocked.minBuild, 5);
    assert.equal(blocked.channel, 'web');
    assert.equal((await quotaWith('web', 5)).statusCode, 200);
    assert.equal((await quotaWith('play', 4)).statusCode, 200);

    // Partial nested update preserves web override
    const savedPlay = await update({ appVersions: { play: { minBuild: 3 } } });
    assert.equal(savedPlay.appVersions.effective.web.minBuild, 5);
    assert.deepEqual(savedPlay.appVersions.effective.web.notes, note);
    assert.equal(savedPlay.appVersions.effective.play.minBuild, 3);

    // Audit recorded appVersions update
    const audit = (await check(req('GET', '/admin/v1/audit', owner), 200)).json().items;
    assert.ok(audit.some(({ action, meta }) => action === 'settings.update' && meta.appVersions?.web?.minBuild === 5));

    // CI updates app-versions.json: raising file minBuild to 7 clamps effective to 7; rolling latestBuild to 4 clamps to 4
    writeFileSync(appVersionsFile, JSON.stringify(makeAppVersions({
      web: appChannel({ latestBuild: 12, latestVersion: '1.3.0', minBuild: 7, minBuildEnforceAt: null, notes: { vi: 'Ghi chú gốc', en: 'Original note' } })
    })));
    assert.equal((await versionOf('web', 6)).minBuild, 7);
    assert.equal((await check(get(owner), 200)).json().appVersions.effective.web.minBuild, 7);

    writeFileSync(appVersionsFile, JSON.stringify(makeAppVersions({
      web: appChannel({ latestBuild: 4, latestVersion: '1.0.4', minBuild: 2, minBuildEnforceAt: farFuture, notes: { vi: 'Ghi chú gốc', en: 'Original note' } })
    })));
    assert.equal((await versionOf('web', 4)).minBuild, 4);
    assert.equal((await versionOf('web', 4)).status, 'up_to_date');

    // Clear web minBuild while keeping web notes, then clear web notes and play minBuild
    const clearedMin = await update({ appVersions: { web: { minBuild: null } } });
    assert.equal(clearedMin.appVersions.overrides.web?.minBuild, undefined);
    assert.deepEqual(clearedMin.appVersions.effective.web.notes, note);
    assert.equal((await quotaWith('web', 1)).statusCode, 200);

    const clearedAll = await update({ appVersions: { web: { notes: null }, play: { minBuild: null } } });
    assert.equal(clearedAll.appVersions.overrides.web, undefined);
    assert.equal(clearedAll.appVersions.overrides.play, undefined);
    assert.deepEqual((await versionOf('web', 4)).notes, { vi: 'Ghi chú gốc', en: 'Original note' });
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
    const opened = (await check(start(), 200)).json();
    const heartbeat = () => send('POST', `/v1/live/session/${opened.sessionId}/heartbeat`);
    await check(heartbeat(), 204);
    await update({ liveCall: false });
    await check(heartbeat(), 404, 'live_session_not_found');
    await update({ liveCall: null, LIVE_MAX_SESSIONS_PER_DAY: 0 });
    await check(heartbeat(), 404, 'live_session_not_found');
    assert.equal((await check(start(), 429, 'quota_exceeded')).json().capability, 'live_session');
    await update({ LIVE_MAX_SESSIONS_PER_DAY: null });
  });

  await t.test('split toggles: liveVideo, friendVoiceCalls/friendVideoCalls, visionCamera/visionChatImage, chat pauses /friends, and new runtime caps', async () => {
    // 1. Giữ khóa lạ trong DB khi cập nhật qua admin
    const d = await ctx.db();
    await d.execute(sql`update admin_runtime_settings set overrides = overrides || '{"futureUnknownKey": true}'::jsonb where id = 1`);
    await update({ visionCamera: false });
    const [rawRow] = await d.select({ overrides: schema.adminRuntimeSettings.overrides }).from(schema.adminRuntimeSettings);
    assert.equal(rawRow.overrides.futureUnknownKey, true);
    assert.equal(rawRow.overrides.visionCamera, false);
    assert.equal('futureUnknownKey' in (await check(get(owner), 200)).json().overrides, false);

    // 2. Tách camera học từ vựng (visionCamera) và ảnh chat Cu Tít (visionChatImage)
    const turnPhoto = () => send('POST', '/v1/chat/turn', { sessionId: randomUUID(), userText: 'ảnh gì đây', imageBase64 }, { accept: 'application/json' });
    const visionLabel = () => send('POST', '/v1/vision/label', { imageBase64 });
    await check(visionLabel(), 503, 'vision_disabled');
    const callsBeforePhoto = providerCalls;
    const photoAllowed = await turnPhoto();
    assert.notEqual(photoAllowed.json().error, 'vision_disabled');
    assert.ok(providerCalls > callsBeforePhoto);
    await update({ visionCamera: null, visionChatImage: false });
    await check(visionLabel(), 200);
    const callsBeforeBlocked = providerCalls;
    await check(turnPhoto(), 503, 'vision_disabled');
    assert.equal(providerCalls, callsBeforeBlocked);
    await update({ visionChatImage: null });

    // 3. Công tắc riêng video Live
    await check(send('POST', '/v1/sync', { events: [
      { clientEventId: randomUUID(), at: ctx.clock().toISOString(), type: 'consent.grant', key: 'liveVideo', version: '1' }
    ] }), 200);
    const liveVideoBody = { ...liveBody, video: true };
    const openedVideo = (await check(send('POST', '/v1/live/session', liveVideoBody), 200)).json();
    await update({ liveVideo: false });
    await check(send('POST', `/v1/live/session/${openedVideo.sessionId}/heartbeat`), 404, 'live_session_not_found');
    await check(send('POST', '/v1/live/session', liveVideoBody), 404, 'live_video_disabled');
    const openedAudio = (await check(send('POST', '/v1/live/session', liveBody), 200)).json();
    await check(send('POST', `/v1/live/session/${openedAudio.sessionId}/end`), 200);
    await update({ liveVideo: null });

    // 4. Tách gọi thoại / video bạn bè
    const peer = await registerUser(ctx, 'ban.goi');
    const sendPeer = (method, url, payload) => req(method, url, peer.appAccessToken, payload);
    await check(sendPeer('PUT', '/v1/friends/profile', { displayName: 'Bạn Gọi' }), 200);
    await check(sendPeer('PUT', '/v1/chat/handle', { handle: 'bangoi' }), 200);
    const [u1, u2] = learner.userId < peer.userId ? [learner.userId, peer.userId] : [peer.userId, learner.userId];
    const [fr] = await d.insert(schema.friendships).values({ userA: u1, userB: u2 }).returning({ id: schema.friendships.id });
    const dmId = (await check(send('POST', '/v1/chat/conversations', { peerFriendshipId: fr.id }), 200)).json().id;

    await update({ friendVideoCalls: false });
    await check(send('POST', '/v1/calls', { conversationId: dmId, kind: 'video' }), 404, 'call_not_found');
    const voiceCallId = (await check(send('POST', '/v1/calls', { conversationId: dmId, kind: 'voice' }), 200)).json().callId;
    await check(sendPeer('POST', `/v1/calls/${voiceCallId}/decline`), 204);

    const voiceCall2 = (await check(send('POST', '/v1/calls', { conversationId: dmId, kind: 'voice' }), 200)).json().callId;
    await update({ friendVideoCalls: null, friendVoiceCalls: false });
    await check(send('POST', '/v1/calls', { conversationId: dmId, kind: 'voice' }), 404, 'call_not_found');
    await check(sendPeer('POST', `/v1/calls/${voiceCall2}/join`), 404, 'call_not_found');
    await check(sendPeer('POST', `/v1/calls/${voiceCall2}/decline`), 204);
    const videoCallId = (await check(send('POST', '/v1/calls', { conversationId: dmId, kind: 'video' }), 200)).json().callId;
    await check(sendPeer('POST', `/v1/calls/${videoCallId}/decline`), 204);
    await update({ friendVoiceCalls: null });

    // 5. Tạm tắt chat chặn /v1/friends nhưng giữ /chat/settings, DELETE /friends/:id, blocks
    await update({ chat: false });
    await check(send('GET', '/v1/friends'), 404, 'chat_disabled');
    await check(send('PUT', '/v1/friends/profile', { displayName: 'Khóa' }), 404, 'chat_disabled');
    await check(send('POST', '/v1/friends/invite'), 404, 'chat_disabled');
    assert.equal((await check(send('GET', '/v1/chat/settings'), 200)).json().chatAvailable, false);
    await check(send('PUT', `/v1/chat/blocks/${peer.userId}`), 200);
    await check(send('DELETE', `/v1/chat/blocks/${peer.userId}`), 200);
    await update({ chat: null });
    await check(send('GET', '/v1/friends'), 200);

    // 6. Trần GROUP_SOFT_CAP, FRIEND_INVITE_RATE_LIMIT_PER_MINUTE, AUTH_RATE_LIMIT_PER_MINUTE, MAIL_RESET_RESERVE_RATIO
    await update({ GROUP_SOFT_CAP: 1 });
    await check(send('POST', '/v1/chat/conversations', { title: 'Nhóm test', memberIds: [peer.userId] }), 409, 'group_full');
    await update({ GROUP_SOFT_CAP: null });

    await update({ FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: 1 });
    await check(sendPeer('POST', '/v1/friends/invite'), 200);
    await check(sendPeer('POST', '/v1/friends/invite'), 429);
    await update({ FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: null });

    await check(put({ AUTH_RATE_LIMIT_PER_MINUTE: 9 }), 400, 'invalid_request');
    await update({ AUTH_RATE_LIMIT_PER_MINUTE: 10 });
    for (let i = 0; i < 9; i++) {
      await check(req('GET', '/v1/auth/nonce', '', undefined, { 'x-forwarded-for': '203.0.113.77' }), 200);
    }
    await check(req('POST', '/v1/auth/guest', '', undefined, { 'x-forwarded-for': '203.0.113.77' }), 200);
    await check(req('POST', '/v1/auth/guest', '', undefined, { 'x-forwarded-for': '203.0.113.77' }), 429);
    await check(req('GET', '/v1/auth/nonce', '', undefined, { 'x-forwarded-for': '203.0.113.77' }), 429);
    await update({ AUTH_RATE_LIMIT_PER_MINUTE: null });

    // Kiểm FEEDBACK_IP_PER_HOUR và CHAT_RATE_LIMIT_PER_MINUTE qua API settings (chặn >= ceiling, nhận < ceiling)
    const ceilingsNow = (await check(get(owner), 200)).json().ceilings;
    await check(put({ FEEDBACK_IP_PER_HOUR: ceilingsNow.FEEDBACK_IP_PER_HOUR }), 400, 'invalid_request');
    await check(put({ CHAT_RATE_LIMIT_PER_MINUTE: ceilingsNow.CHAT_RATE_LIMIT_PER_MINUTE }), 400, 'invalid_request');
    await check(put({ MAIL_RESET_RESERVE_RATIO: ceilingsNow.MAIL_RESET_RESERVE_RATIO }), 400, 'invalid_request');
    assert.equal((await update({ FEEDBACK_IP_PER_HOUR: 1, CHAT_RATE_LIMIT_PER_MINUTE: 50, MAIL_RESET_RESERVE_RATIO: 0.1 })).effective.MAIL_RESET_RESERVE_RATIO, 0.1);
    await update({ FEEDBACK_IP_PER_HOUR: null, CHAT_RATE_LIMIT_PER_MINUTE: null, MAIL_RESET_RESERVE_RATIO: null });
  });
});

test('các tuyến dùng hạn mức được cập nhật trong lúc Gateway chạy', async () => {
  const ctx = await makeAdminApp({ CHAT_ENABLED: 'true', DILIGENCE_ENABLED: 'true' }, {
    chatEligibility: async () => ({ ok: true })
  });
  try {
    await createAdmin(ctx, 'chu.app');
    const { accessToken: owner } = await enrollFully(ctx, 'chu.app');
    const learner = await registerUser(ctx, 'ban.hoc');
    const routes = [
      ['POST', '/v1/chat/attachments', 415],
      ['GET', '/v1/push/preferences', 200],
      ['GET', '/v1/chat/warnings', 200],
      ['POST', '/v1/chat/push-capability', 503],
      ['POST', '/v1/diligence/choice', 400],
      ['POST', '/v1/diligence/xp/choice', 400]
    ];
    const request = (method, url) => ctx.app.inject({
      method, url, headers: bearer(learner.appAccessToken), ...(method === 'POST' ? { payload: {} } : {})
    });
    for (const [method, url, status] of routes) assert.equal((await request(method, url)).statusCode, status, `${method} ${url}`);
    const updated = await ctx.app.inject({
      method: 'PUT', url: '/admin/v1/settings', headers: bearer(owner),
      payload: { CHAT_RATE_LIMIT_PER_MINUTE: 1, FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: 1 }
    });
    assert.equal(updated.statusCode, 200, updated.body);
    for (const [method, url] of routes) assert.equal((await request(method, url)).statusCode, 429, `${method} ${url}`);
  } finally {
    await ctx.close();
  }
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
  assert.equal(settings.invalidKey({ tts: false }), 'tts');
  assert.equal(settings.invalidKey({ aiImport: false }), 'aiImport');
  assert.equal(settings.invalidKey({ privateEventSharing: false }), 'privateEventSharing');
  assert.equal((await settings.read()).effective.LIVE_MAX_CALL_SECONDS, 120);
  assert.equal(await settings.enabled('chat'), false);
  assert.equal(await settings.enabled('privateEventSharing'), false);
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

  // Sàn hạn mức cho app đã cài & bỏ khóa CHAT_WAVEFORM_MAX / CHAT_IMAGE_MAX_EDGE (giữ hằng số cũ)
  assert.equal(CHAT_LIMITS.waveformMax, 64);
  assert.equal(CHAT_LIMITS.imageMaxEdge, 1280);
  assert.equal(AdminRuntimeLimitKeySchema.options.includes('CHAT_WAVEFORM_MAX'), false);
  assert.equal(AdminRuntimeLimitKeySchema.options.includes('CHAT_IMAGE_MAX_EDGE'), false);
  assert.equal(settings.invalidKey({ CHAT_PAGE_MAX: 39 }), 'CHAT_PAGE_MAX');
  assert.equal(settings.invalidKey({ CHAT_PAGE_MAX: 40 }), undefined);
  assert.equal(settings.invalidKey({ CHAT_BAD_HANDLE_LOOKUPS_PER_HOUR: 0 }), 'CHAT_BAD_HANDLE_LOOKUPS_PER_HOUR');
  assert.equal(settings.invalidKey({ CHAT_REPORTS_PER_DAY: 0 }), 'CHAT_REPORTS_PER_DAY');
  assert.equal(settings.invalidKey({ CHAT_IMAGE_BYTES: CHAT_LIMITS.imageBytes - 1 }), 'CHAT_IMAGE_BYTES');
  assert.equal(settings.invalidKey({ CHAT_VOICE_BYTES: CHAT_LIMITS.voiceBytes - 1 }), 'CHAT_VOICE_BYTES');
  assert.equal(settings.invalidKey({ CHAT_VOICE_MS: CHAT_LIMITS.voiceMs - 1 }), 'CHAT_VOICE_MS');
  assert.equal(settings.invalidKey({ CHAT_REPORT_NOTE_MAX: CHAT_LIMITS.reportNoteMax - 1 }), 'CHAT_REPORT_NOTE_MAX');
  const higherNoteSettings = new RuntimeSettings(
    { async get() { return { select: () => ({ from: async () => [{ overrides: { CHAT_REPORT_NOTE_MAX: CHAT_LIMITS.reportNoteMax } }] }) }; } },
    { ...runtimeCeilings(config, false, false), CHAT_REPORT_NOTE_MAX: CHAT_LIMITS.reportNoteMax + 100 },
    () => warnings++,
    () => now
  );
  assert.equal(higherNoteSettings.invalidKey({ CHAT_REPORT_NOTE_MAX: CHAT_LIMITS.reportNoteMax - 1 }), 'CHAT_REPORT_NOTE_MAX');
  assert.equal(higherNoteSettings.invalidKey({ CHAT_REPORT_NOTE_MAX: CHAT_LIMITS.reportNoteMax }), undefined);
  assert.equal((await higherNoteSettings.read()).effective.CHAT_REPORT_NOTE_MAX, CHAT_LIMITS.reportNoteMax);

  // applyAppVersionOverrides + buildAllowed: enforces immediately when raised above file minBuild, clamps both ends
  const file = makeAppVersions({
    web: appChannel({ latestBuild: 10, latestVersion: '1.2.0', minBuild: 2, minBuildEnforceAt: '2099-01-01T00:00:00.000Z' })
  });
  const effectiveStore = {
    get: () => applyAppVersionOverrides(file, { web: { minBuild: 5, notes: { vi: 'Mới', en: 'New' } } })
  };
  const nowMs = Date.parse('2026-12-26T00:00:00.000Z');
  assert.equal(buildAllowed(effectiveStore, 4, 'web', nowMs), false);
  assert.equal(buildAllowed(effectiveStore, 5, 'web', nowMs), true);
  assert.equal(buildAllowed(effectiveStore, 4, 'play', nowMs), true);
  assert.equal(applyAppVersionOverrides(file, { web: { minBuild: 1 } }).web.minBuild, 2);
  assert.equal(applyAppVersionOverrides(file, { web: { minBuild: 99 } }).web.minBuild, 10);
});

test('passwordRegistration toggle: đóng đăng ký mật khẩu mới, giữ đăng nhập cũ/khách/mã khôi phục', async () => {
  const ctx = await makeAdminApp({ RATE_LIMIT_PER_MINUTE: '1000', ADMIN_API_RATE_LIMIT_PER_MINUTE: '1000' });
  try {
    await createAdmin(ctx, 'chu.app');
    await createAdmin(ctx, 'nv.support', 'support');
    const { accessToken: owner } = await enrollFully(ctx, 'chu.app');
    const { accessToken: support } = await enrollFully(ctx, 'nv.support');

    const req = (method, url, token, payload) =>
      ctx.app.inject({ method, url, payload, headers: token ? bearer(token) : {} });

    // Mặc định đang mở
    const openRes = await req('GET', '/v1/auth/registration-options');
    assert.equal(openRes.statusCode, 200);
    assert.equal(openRes.headers['cache-control'], 'no-store');
    assert.deepEqual(openRes.json(), { passwordRegistrationOpen: true });

    // Tạo sẵn tài khoản cũ và khách trước khi đóng
    await registerUser(ctx, 'cu.nguoi');
    const guestRes = await req('POST', '/v1/auth/guest', '', {});
    assert.equal(guestRes.statusCode, 200, guestRes.body);
    const guest = guestRes.json();

    // Phân quyền & kiểm tra giá trị
    assert.equal((await req('PUT', '/admin/v1/settings', support, { passwordRegistration: false })).statusCode, 403);
    assert.equal((await req('PUT', '/admin/v1/settings', owner, { passwordRegistration: true })).statusCode, 400);

    // Chủ app tạm đóng đăng ký mật khẩu mới
    const closed = await req('PUT', '/admin/v1/settings', owner, { passwordRegistration: false });
    assert.equal(closed.statusCode, 200, closed.body);
    assert.equal(closed.json().effective.passwordRegistration, false);

    // Có ghi nhật ký quản trị
    const audit = (await req('GET', '/admin/v1/audit?action=settings.update', owner)).json().items;
    assert.ok(audit.some((r) => r.meta?.passwordRegistration === false && r.actorUsername === 'chu.app'));

    // App đọc được trạng thái đang đóng; không bật cờ aiPaused
    const statusRes = await req('GET', '/v1/auth/registration-options');
    assert.equal(statusRes.statusCode, 200);
    assert.deepEqual(statusRes.json(), { passwordRegistrationOpen: false });
    assert.equal((await req('GET', '/v1/app/version?channel=web&build=1')).json().aiPaused, false);

    // Chặn đăng ký mới (không lộ username_taken) và chặn nâng cấp khách sang mật khẩu
    const regNew = await req('POST', '/v1/auth/register', '', { username: 'nguoi.moi', password: PW });
    assert.equal(regNew.statusCode, 503);
    assert.equal(regNew.json().error, 'registration_closed');

    const regDup = await req('POST', '/v1/auth/register', '', { username: 'cu.nguoi', password: PW });
    assert.equal(regDup.statusCode, 503);
    assert.equal(regDup.json().error, 'registration_closed');

    const regUpgrade = await req('POST', '/v1/auth/register', guest.accessToken, { username: 'nang.cap', password: PW });
    assert.equal(regUpgrade.statusCode, 503);
    assert.equal(regUpgrade.json().error, 'registration_closed');

    // Đăng nhập tài khoản cũ, tạo khách mới, dùng mã khôi phục vẫn chạy bình thường
    const loginRes = await req('POST', '/v1/auth/login', '', { username: 'cu.nguoi', password: PW });
    assert.equal(loginRes.statusCode, 200, loginRes.body);
    assert.equal((await req('POST', '/v1/auth/guest', '', {})).statusCode, 200);
    assert.equal((await req('POST', '/v1/auth/recover', '', { recoveryCode: guest.recoveryCode })).statusCode, 200);

    // Mở lại đăng ký
    const reopened = await req('PUT', '/admin/v1/settings', owner, { passwordRegistration: null });
    assert.equal(reopened.statusCode, 200, reopened.body);
    assert.equal(reopened.json().effective.passwordRegistration, true);
    assert.deepEqual((await req('GET', '/v1/auth/registration-options')).json(), { passwordRegistrationOpen: true });
    assert.equal((await req('POST', '/v1/auth/register', '', { username: 'nguoi.moi', password: PW })).statusCode, 200);
  } finally {
    await ctx.close();
  }
});
