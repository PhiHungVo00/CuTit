import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  LiveEndResponseSchema,
  LiveSessionResponseSchema,
  LiveStatusResponseSchema,
  LiveWordsResponseSchema
} from '@vietlearning/contracts';
import { loadConfig } from '../dist/config.js';
import { LlmProviderError } from '../dist/providers/llm.js';
import { setTimeout as delay } from 'node:timers/promises';
import { GeminiLiveProvider } from '../dist/providers/live.js';
import { DbGlobalQuotaStore, DbQuotaStore } from '../dist/pipeline/DbQuotaStore.js';
import { InMemoryGlobalQuotaStore, InMemoryQuotaStore, quotaDay, quotaResetAt } from '../dist/pipeline/QuotaStore.js';
import { createDbProvider, schema } from '../dist/db/client.js';
import { makeApp, guest } from './helpers.mjs';

/** Gọi trực tiếp Gemini Live: token tạm, quota giây/phiên, đồng ý 'live', không lộ khóa/token. */
const SECRET = 'l'.repeat(40);
const API_KEY = 'AIzaLIVE_TEST_KEY_0123456789abcdef';
const TOKEN = 'auth_tokens/ephemeral-secret-abc';
const LIVE_WS_URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';
const T0 = new Date('2026-12-23T03:00:00.000Z');

const BASE_ENV = {
  JWT_SECRET: SECRET,
  GEMINI_API_KEY: API_KEY,
  LIVE_CALL_ENABLED: 'true',
  LIVE_MODEL: 'gemini-4-live',
  LIVE_VOICE: 'Kore',
  LIVE_MAX_CALL_SECONDS: '300',
  LIVE_MAX_SECONDS_PER_DAY: '1200',
  GLOBAL_MAX_LIVE_SECONDS_PER_DAY: '7200',
  LIVE_MAX_SESSIONS_PER_DAY: '12',
  LIVE_HEARTBEAT_SECONDS: '20',
  RATE_LIMIT_PER_MINUTE: '1000'
};

function fakeLive(initial = {}) {
  const calls = [];
  const state = { fail: initial.fail ?? null, token: initial.token ?? TOKEN, calls };
  const provider = {
    name: 'fake-live',
    calls,
    state,
    async mint(input) {
      calls.push(input);
      if (state.fail) throw state.fail;
      return { token: state.token, model: 'gemini-4-live', url: LIVE_WS_URL };
    }
  };
  return provider;
}

const sessionBody = (extra = {}) => ({
  persona: 'be_cu_tit',
  dialect: 'north',
  level: 1,
  explanationLanguage: 'vi',
  video: false,
  ...extra
});

const sessionRequest = (a, headers, extra = {}) =>
  a.inject({ method: 'POST', url: '/v1/live/session', headers, payload: sessionBody(extra) });
const statusRequest = (a, headers) => a.inject({ method: 'GET', url: '/v1/live/status', headers });
const heartbeatRequest = (a, headers, id) =>
  a.inject({ method: 'POST', url: `/v1/live/session/${id}/heartbeat`, headers });
const endRequest = (a, headers, id) =>
  a.inject({ method: 'POST', url: `/v1/live/session/${id}/end`, headers });
const wordsRequest = (a, headers, turns) =>
  a.inject({ method: 'POST', url: '/v1/live/words', headers, payload: { turns } });

async function grantLive(a, headers, { key = 'live', version = '1', at = T0 } = {}) {
  const r = await a.inject({
    method: 'POST',
    url: '/v1/sync',
    headers,
    payload: { events: [{ clientEventId: randomUUID(), at: at.toISOString(), type: 'consent.grant', key, version }] }
  });
  assert.equal(r.statusCode, 200, r.body);
}

async function revokeLive(a, headers, { key = 'live', at = T0 } = {}) {
  const r = await a.inject({
    method: 'POST',
    url: '/v1/sync',
    headers,
    payload: { events: [{ clientEventId: randomUUID(), at: at.toISOString(), type: 'consent.revoke', key }] }
  });
  assert.equal(r.statusCode, 200, r.body);
}

const okWordsLlm = (candidates, tokens = 40) => {
  const calls = [];
  return {
    name: 'fake-llm',
    calls,
    async generateJson(req) {
      calls.push(req);
      return { json: { newWords: candidates }, tokens, provider: 'fake:llm' };
    }
  };
};

// ---------- cấu hình + provider ----------
test('cấu hình LIVE_*: mặc định tắt, nhận giới hạn 0; provider tạo token tạm đúng thân yêu cầu', async () => {
  const cfg = loadConfig({ NODE_ENV: 'test' });
  assert.equal(cfg.LIVE_CALL_ENABLED, false);
  assert.equal(cfg.LIVE_MODEL, 'gemini-4-live');
  assert.equal(cfg.LIVE_VOICE, 'Kore');
  assert.equal(cfg.LIVE_MAX_CALL_SECONDS, 300);
  assert.equal(cfg.LIVE_MAX_SECONDS_PER_DAY, 1200);
  assert.equal(cfg.GLOBAL_MAX_LIVE_SECONDS_PER_DAY, 7200);
  assert.equal(cfg.LIVE_MAX_SESSIONS_PER_DAY, 12);
  assert.equal(cfg.LIVE_HEARTBEAT_SECONDS, 20);
  const zero = loadConfig({
    NODE_ENV: 'test',
    LIVE_MAX_CALL_SECONDS: '0',
    LIVE_MAX_SECONDS_PER_DAY: '0',
    GLOBAL_MAX_LIVE_SECONDS_PER_DAY: '0',
    LIVE_MAX_SESSIONS_PER_DAY: '0'
  });
  assert.equal(zero.LIVE_MAX_CALL_SECONDS, 0);
  assert.equal(zero.LIVE_MAX_SECONDS_PER_DAY, 0);
  assert.equal(zero.GLOBAL_MAX_LIVE_SECONDS_PER_DAY, 0);
  assert.equal(zero.LIVE_MAX_SESSIONS_PER_DAY, 0);

  const calls = [];
  const fetchFake = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({ name: 'auth_tokens/tok-xyz' }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const provider = new GeminiLiveProvider(API_KEY, 'gemini-4-live', 5000, fetchFake);
  const expiresAt = new Date(T0.getTime() + 120_000);
  const newSessionExpiresAt = new Date(T0.getTime() + 60_000);
  const out = await provider.mint({ systemInstruction: 'Hệ thống', voice: 'Kore', expiresAt, newSessionExpiresAt });
  assert.deepEqual(out, { token: 'auth_tokens/tok-xyz', model: 'gemini-4-live', url: LIVE_WS_URL });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/auth_tokens');
  assert.equal(LIVE_WS_URL, 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['x-goog-api-key'], API_KEY);
  assert.equal(calls[0].init.headers['content-type'], 'application/json');
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(body, {
    uses: 1,
    expireTime: '2026-12-23T03:02:00.000Z',
    newSessionExpireTime: '2026-12-23T03:01:00.000Z',
    bidiGenerateContentSetup: {
      model: 'models/gemini-4-live',
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } }
      },
      systemInstruction: { parts: [{ text: 'Hệ thống' }] },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      contextWindowCompression: { slidingWindow: {} },
      sessionResumption: {}
    }
  });

  const httpBad = new GeminiLiveProvider(API_KEY, 'gemini-4-live', 5000, async () => new Response('no', { status: 403 }));
  await assert.rejects(() => httpBad.mint({ systemInstruction: 's', voice: 'Kore', expiresAt, newSessionExpiresAt }),
    (e) => e instanceof LlmProviderError && !e.message.includes(API_KEY));
  const netBad = new GeminiLiveProvider(API_KEY, 'gemini-4-live', 5000, async () => { throw new Error(`mạng ${API_KEY}`); });
  await assert.rejects(() => netBad.mint({ systemInstruction: 's', voice: 'Kore', expiresAt, newSessionExpiresAt }),
    (e) => e instanceof LlmProviderError && !e.message.includes(API_KEY));
});

test('POST /live/session dùng provider thật + liveFetch: expireTime theo allotted seconds, prompt không JSON, video=false có câu không hình', async () => {
  let now = new Date(T0);
  const clock = () => now;
  const fetchCalls = [];
  const fetchFake = async (url, init) => {
    fetchCalls.push({ url: String(url), init });
    return new Response(JSON.stringify({ name: TOKEN }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const a = await makeApp(
    { ...BASE_ENV, LIVE_MAX_CALL_SECONDS: '120', LIVE_MAX_SECONDS_PER_DAY: '220' },
    { clock, liveFetch: fetchFake }
  );
  try {
    const g = await guest(a);
    await grantLive(a, g.headers);
    const r = await sessionRequest(a, g.headers, { persona: 'co_giao', dialect: 'south', level: 3, explanationLanguage: 'en', video: false });
    assert.equal(r.statusCode, 200, r.body);
    const body = LiveSessionResponseSchema.parse(r.json());
    assert.equal(body.token, TOKEN);
    assert.equal(body.model, 'gemini-4-live');
    assert.equal(body.url, LIVE_WS_URL);
    assert.equal(body.maxSeconds, 120);
    assert.equal(body.heartbeatSeconds, 20);
    assert.equal(body.expiresAt, new Date(T0.getTime() + 120_000).toISOString());
    assert.equal(fetchCalls.length, 1);
    const reqBody = JSON.parse(fetchCalls[0].init.body);
    assert.equal(reqBody.expireTime, new Date(T0.getTime() + 120_000).toISOString());
    assert.equal(reqBody.newSessionExpireTime, new Date(T0.getTime() + 60_000).toISOString());
    assert.equal(reqBody.uses, 1);
    assert.equal(reqBody.bidiGenerateContentSetup.model, 'models/gemini-4-live');
    assert.deepEqual(reqBody.bidiGenerateContentSetup.generationConfig.responseModalities, ['AUDIO']);
    assert.equal(reqBody.bidiGenerateContentSetup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Kore');
    const prompt = reqBody.bidiGenerateContentSetup.systemInstruction.parts[0].text;
    assert.match(prompt, /Cô giáo Lan/);
    assert.match(prompt, /B1/);
    assert.match(prompt, /miền Nam/);
    assert.match(prompt, /Cuộc gọi này không có hình\./);
    assert.doesNotMatch(prompt, /JSON/i);
    assert.equal(fetchCalls[0].init.headers['x-goog-api-key'], API_KEY);

    // video=true: không còn câu "Cuộc gọi này không có hình."
    await grantLive(a, g.headers, { key: 'liveVideo' });
    const r2 = await sessionRequest(a, g.headers, { video: true });
    assert.equal(r2.statusCode, 200, r2.body);
    assert.equal(r2.json().maxSeconds, 100);
    const request2 = JSON.parse(fetchCalls[1].init.body);
    assert.equal(request2.expireTime, new Date(T0.getTime() + 100_000).toISOString());
    const prompt2 = request2.bidiGenerateContentSetup.systemInstruction.parts[0].text;
    assert.doesNotMatch(prompt2, /Cuộc gọi này không có hình\./);
    assert.doesNotMatch(prompt2, /JSON/i);
  } finally {
    await a.close();
  }
});

// ---------- tắt / thiếu khóa / giới hạn 0 ----------
test('cờ tắt hoặc thiếu khóa trả 404; hạn mức 0 trả 429 sau khi có đồng ý', async () => {
  const a = await makeApp({ JWT_SECRET: SECRET, RATE_LIMIT_PER_MINUTE: '1000' }, { live: fakeLive(), clock: () => T0 });
  try {
    const g = await guest(a);
    const st = await statusRequest(a, g.headers);
    assert.equal(st.statusCode, 200, st.body);
    const status = LiveStatusResponseSchema.parse(st.json());
    assert.equal(status.enabled, false);
    const r = await sessionRequest(a, g.headers);
    assert.equal(r.statusCode, 404);
    assert.equal(r.json().error, 'live_disabled');
  } finally {
    await a.close();
  }

  const noKey = await makeApp({ JWT_SECRET: SECRET, LIVE_CALL_ENABLED: 'true', RATE_LIMIT_PER_MINUTE: '1000' }, { clock: () => T0 });
  try {
    const g = await guest(noKey);
    await grantLive(noKey, g.headers);
    const status = LiveStatusResponseSchema.parse((await statusRequest(noKey, g.headers)).json());
    assert.equal(status.enabled, false);
    const r = await sessionRequest(noKey, g.headers);
    assert.equal(r.statusCode, 404);
    assert.equal(r.json().error, 'live_disabled');
  } finally {
    await noKey.close();
  }

  for (const zeroEnv of [
    { LIVE_MAX_CALL_SECONDS: '0' },
    { LIVE_MAX_SECONDS_PER_DAY: '0' },
    { GLOBAL_MAX_LIVE_SECONDS_PER_DAY: '0' },
    { LIVE_MAX_SESSIONS_PER_DAY: '0' }
  ]) {
    const b = await makeApp({ ...BASE_ENV, ...zeroEnv }, { live: fakeLive(), clock: () => T0 });
    try {
      const g = await guest(b);
      await grantLive(b, g.headers);
      const status = LiveStatusResponseSchema.parse((await statusRequest(b, g.headers)).json());
      assert.equal(status.enabled, true, JSON.stringify(zeroEnv));
      const r = await sessionRequest(b, g.headers);
      assert.equal(r.statusCode, 429, JSON.stringify(zeroEnv));
      assert.equal(r.json().error, 'quota_exceeded');
      if (zeroEnv.GLOBAL_MAX_LIVE_SECONDS_PER_DAY) {
        assert.equal(r.json().capability, 'live');
        assert.equal(r.json().scope, 'global');
      }
    } finally {
      await b.close();
    }
  }
});

test('yêu cầu tài khoản thật: AUTH_REQUIRED=false (ẩn danh) => 401 unauthorized', async () => {
  const a = await makeApp({ ...BASE_ENV, AUTH_REQUIRED: 'false' }, { live: fakeLive(), clock: () => T0 });
  try {
    const st = await statusRequest(a, {});
    assert.equal(st.statusCode, 401);
    assert.equal(st.json().error, 'unauthorized');
    assert.equal((await sessionRequest(a, {})).statusCode, 401);
    assert.equal((await heartbeatRequest(a, {}, randomUUID())).statusCode, 401);
    assert.equal((await endRequest(a, {}, randomUUID())).statusCode, 401);
    assert.equal((await wordsRequest(a, {}, [{ role: 'assistant', text: 'Xin chào' }])).statusCode, 401);
  } finally {
    await a.close();
  }
});

// ---------- đồng ý ----------
test('đồng ý live: thiếu/phiên bản 0/đã rút lại => 403 live_consent_required; đồng ý v1 mới gọi được', async () => {
  const live = fakeLive();
  const a = await makeApp(BASE_ENV, { live, clock: () => T0 });
  try {
    const g1 = await guest(a);
    const g2 = await guest(a);
    let r = await sessionRequest(a, g1.headers);
    assert.equal(r.statusCode, 403);
    assert.equal(r.json().error, 'live_consent_required');
    assert.equal(live.calls.length, 0);

    // Người khác đã đồng ý không tính cho người này
    await grantLive(a, g2.headers);
    r = await sessionRequest(a, g1.headers);
    assert.equal(r.statusCode, 403);
    assert.equal(r.json().error, 'live_consent_required');

    await grantLive(a, g1.headers, { version: '0' });
    r = await sessionRequest(a, g1.headers);
    assert.equal(r.statusCode, 403);
    assert.equal(r.json().error, 'live_consent_required');

    await grantLive(a, g1.headers, { version: '1' });
    await revokeLive(a, g1.headers);
    r = await sessionRequest(a, g1.headers);
    assert.equal(r.statusCode, 403);
    assert.equal(r.json().error, 'live_consent_required');

    await grantLive(a, g1.headers, { version: '1' });
    r = await sessionRequest(a, g1.headers);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(live.calls.length, 1);
  } finally {
    await a.close();
  }
});

test('video cần thêm liveVideo bản 1 trở lên và không trừ hạn mức khi bị từ chối', async () => {
  const live = fakeLive();
  const a = await makeApp({ ...BASE_ENV, LIVE_MAX_SESSIONS_PER_DAY: '1' }, { live, clock: () => T0 });
  try {
    const g = await guest(a);
    await grantLive(a, g.headers);
    const before = (await statusRequest(a, g.headers)).json();
    for (const [index, version] of [undefined, '0', 'abc'].entries()) {
      if (version !== undefined) {
        await grantLive(a, g.headers, { key: 'liveVideo', version, at: new Date(T0.getTime() + index) });
      }
      const r = await sessionRequest(a, g.headers, { video: true });
      assert.equal(r.statusCode, 403, r.body);
      assert.equal(r.json().error, 'live_consent_required');
      assert.deepEqual((await statusRequest(a, g.headers)).json(), before);
    }
    assert.equal(live.calls.length, 0);

    await grantLive(a, g.headers, { key: 'liveVideo', version: '1', at: new Date(T0.getTime() + 3) });
    const r = await sessionRequest(a, g.headers, { video: true });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(live.calls.length, 1);
  } finally {
    await a.close();
  }
});

// ---------- current server consent, including race boundaries ----------
const liveWordsTurns = [{ role: 'assistant', text: 'Xin chào bạn' }];
const consentError = (r) => {
  assert.equal(r.statusCode, 403);
  assert.equal(r.json().error, 'live_consent_required');
  assert.equal(r.json().token, undefined);
  assert.equal(r.json().sessionId, undefined);
  assert.equal(r.json().newWords, undefined);
  assert.equal(r.headers['x-ai-provider'], undefined);
};
function boundary() {
  let entered, release;
  const waiting = new Promise(resolve => { entered = resolve; });
  const resumed = new Promise(resolve => { release = resolve; });
  const reached = async () => {
    let timer;
    try { await Promise.race([waiting, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Expected fixture boundary was not reached')), 5_000); })]); }
    finally { clearTimeout(timer); }
  };
  return { reached, resumed, entered, release };
}

for (const removed of ['live', 'liveVideo']) {
  test(`heartbeat verifies current ${removed} permission, closes own call and refunds once; foreign owner remains 404`, async () => {
    let now = new Date(T0);
    const clock = () => now;
    const db = createDbProvider({ PGLITE_DIR: 'memory://' });
    const quotaStore = new DbQuotaStore(db, clock);
    const globalQuotaStore = new DbGlobalQuotaStore(db, clock);
    const live = fakeLive();
    const a = await makeApp({ ...BASE_ENV, LIVE_MAX_CALL_SECONDS: '120' }, { db, quotaStore, globalQuotaStore, live, clock });
    try {
      const owner = await guest(a), other = await guest(a);
      for (const g of [owner, other]) {
        await grantLive(a, g.headers, { at: now });
        await grantLive(a, g.headers, { key: 'liveVideo', at: now });
      }
      const opened = await sessionRequest(a, owner.headers, { video: removed === 'liveVideo' });
      assert.equal(opened.statusCode, 200);
      const { sessionId } = opened.json();
      assert.equal((await heartbeatRequest(a, owner.headers, sessionId)).statusCode, 204);
      assert.equal((await heartbeatRequest(a, other.headers, sessionId)).statusCode, 404);
      assert.equal(await quotaStore.get(owner.body.userId, 'live'), 120);
      now = new Date(+now + 10_000);
      await revokeLive(a, owner.headers, { key: removed, at: now });
      const rows = await (await db.get()).select().from(schema.consents).where(eq(schema.consents.userId, owner.body.userId));
      assert(!rows.some(row => row.key === removed));
      assert.equal((await heartbeatRequest(a, owner.headers, sessionId)).statusCode, 404);
      assert.equal((await heartbeatRequest(a, owner.headers, sessionId)).statusCode, 404);
      const first = await endRequest(a, owner.headers, sessionId);
      assert.equal(first.statusCode, 200);
      assert.deepEqual(first.json(), { usedSeconds: 30, remainingSeconds: 1170 });
      assert.deepEqual((await endRequest(a, owner.headers, sessionId)).json(), first.json());
      assert.equal(await quotaStore.get(owner.body.userId, 'live'), 30);
      assert.equal(await globalQuotaStore.get('live'), 30);
      assert.equal(live.calls.length, 1);
      if (removed === 'liveVideo') {
        // Audio consent remains valid: do not disable audio-only calls on a video withdrawal.
        assert.equal((await sessionRequest(a, owner.headers, { video: true })).statusCode, 403);
        const audio = await sessionRequest(a, owner.headers);
        assert.equal(audio.statusCode, 200);
        await endRequest(a, owner.headers, audio.json().sessionId);
      } else consentError(await sessionRequest(a, owner.headers));
    } finally { await a.close(); await db.close(); }
  });
}

test('words processing requires current own valid live consent before quota or provider; no grant, invalid grant and revoke fail closed', async () => {
  let now = new Date(T0);
  const clock = () => now;
  const llm = okWordsLlm([{ vi: 'chào', en: 'hello' }]);
  const a = await makeApp(BASE_ENV, { llm, live: fakeLive(), clock });
  try {
    const owner = await guest(a), other = await guest(a);
    await grantLive(a, other.headers, { at: now });
    const spent = async () => (await a.inject({ method: 'GET', url: '/v1/quota', headers: owner.headers })).json().llmTokens.used;
    const initial = await spent();
    consentError(await wordsRequest(a, owner.headers, liveWordsTurns));
    await grantLive(a, owner.headers, { version: '0', at: now });
    consentError(await wordsRequest(a, owner.headers, liveWordsTurns));
    assert.equal(llm.calls.length, 0); assert.equal(await spent(), initial);
    now = new Date(+now + 1000);
    await grantLive(a, owner.headers, { at: now });
    const result = await wordsRequest(a, owner.headers, liveWordsTurns);
    assert.equal(result.statusCode, 200);assert.equal(llm.calls.length, 1);
    const after = await spent();assert(after > initial);
    now = new Date(+now + 1000);
    await revokeLive(a, owner.headers, { at: now });
    consentError(await wordsRequest(a, owner.headers, liveWordsTurns));
    assert.equal(llm.calls.length, 1);assert.equal(await spent(), after);
  } finally { await a.close(); }
  // Consent is required even when only the post-call words provider is configured.
  const llmWithoutLive = okWordsLlm([{ vi: 'chào', en: 'hello' }]);
  const noLive = await makeApp({ ...BASE_ENV, LIVE_CALL_ENABLED: 'false' }, { llm: llmWithoutLive, clock });
  try {
    const owner = await guest(noLive);
    consentError(await wordsRequest(noLive, owner.headers, liveWordsTurns));
    assert.equal(llmWithoutLive.calls.length, 0);
  } finally { await noLive.close(); }
});

for (const cap of ['live', 'llm']) {
  test(`revocation during real DB ${cap} reservation stops provider and returns both holds`, { timeout: 15_000 }, async () => {
    let now = new Date(T0);
    const clock = () => now;
    const db = createDbProvider({ PGLITE_DIR: 'memory://' });
    const quotaStore = new DbQuotaStore(db, clock);
    const globalQuotaStore = new DbGlobalQuotaStore(db, clock);
    const gate = boundary();
    const consume = quotaStore.tryConsume.bind(quotaStore);
    let armed = true;
    quotaStore.tryConsume = async (...args) => {
      const result = await consume(...args);
      if (armed && args[1] === cap && result.ok) { armed = false; gate.entered(); await gate.resumed; }
      return result;
    };
    const live = fakeLive(), llm = okWordsLlm([{ vi: 'chào', en: 'hello' }]);
    const a = await makeApp(BASE_ENV, { db, quotaStore, globalQuotaStore, live, llm, clock });
    let pending;
    try {
      const owner = await guest(a);
      await grantLive(a, owner.headers, { at: now });
      pending = cap === 'live' ? sessionRequest(a, owner.headers) : wordsRequest(a, owner.headers, liveWordsTurns);
      await gate.reached();
      now = new Date(+now + 1000);
      await revokeLive(a, owner.headers, { at: now });
      gate.release();
      consentError(await pending);
      assert.equal(live.calls.length, 0);assert.equal(llm.calls.length, 0);
      for (const key of ['live', 'live_session', 'llm']) {
        assert.equal(await quotaStore.get(owner.body.userId, key), 0);
        assert.equal(await globalQuotaStore.get(key), 0);
      }
    } finally { gate.release(); await pending?.catch(() => {}); await a.close(); await db.close(); }
  });
}

test('video withdrawal while token mint is in flight returns no credential, refunds exact reservation and permits a new audio call', { timeout: 15_000 }, async () => {
  let now = new Date(T0);
  const clock = () => now;
  const db = createDbProvider({ PGLITE_DIR: 'memory://' });
  const quotaStore = new DbQuotaStore(db, clock), globalQuotaStore = new DbGlobalQuotaStore(db, clock);
  const gate = boundary(), live = fakeLive();
  const mint = live.mint.bind(live);
  live.mint = async input => { const token = await mint(input); gate.entered(); await gate.resumed; return token; };
  const a = await makeApp(BASE_ENV, { db, quotaStore, globalQuotaStore, live, clock });
  let pending;
  try {
    const owner = await guest(a);
    await grantLive(a, owner.headers, { at: now });
    await grantLive(a, owner.headers, { key: 'liveVideo', at: now });
    pending = sessionRequest(a, owner.headers, { video: true });
    await gate.reached();
    now = new Date(+now + 1000);
    await revokeLive(a, owner.headers, { key: 'liveVideo', at: now });
    gate.release();
    const denied = await pending;
    consentError(denied);
    assert(!denied.body.includes(TOKEN));assert.equal(live.calls.length, 1);
    for (const key of ['live', 'live_session']) {
      assert.equal(await quotaStore.get(owner.body.userId, key), 0);
      assert.equal(await globalQuotaStore.get(key), 0);
    }
    live.mint = mint;
    const next = await sessionRequest(a, owner.headers);
    assert.equal(next.statusCode, 200);await endRequest(a, owner.headers, next.json().sessionId);
  } finally { gate.release(); await pending?.catch(() => {}); await a.close(); await db.close(); }
});

test('withdrawal while words inference is in flight withholds result; provider call already made is not represented as undone', { timeout: 15_000 }, async () => {
  let now = new Date(T0);
  const gate = boundary(), llm = okWordsLlm([{ vi: 'chào', en: 'hello' }]);
  const generate = llm.generateJson.bind(llm);
  llm.generateJson = async req => { const output = await generate(req); gate.entered(); await gate.resumed; return output; };
  const a = await makeApp(BASE_ENV, { llm, live: fakeLive(), clock: () => now });
  let pending;
  try {
    const owner = await guest(a);
    await grantLive(a, owner.headers, { at: now });
    pending = wordsRequest(a, owner.headers, liveWordsTurns);
    await gate.reached();
    now = new Date(+now + 1000);
    await revokeLive(a, owner.headers, { at: now });
    gate.release();
    consentError(await pending);assert.equal(llm.calls.length, 1);
    assert((await a.inject({ method: 'GET', url: '/v1/quota', headers: owner.headers })).json().llmTokens.used > 0);
  } finally { gate.release(); await pending?.catch(() => {}); await a.close(); }
});

// ---------- hạn mức giây / phiên / hoàn tiền ----------
test('hết giây: còn < 60 giây coi như hết => 429 quota_exceeded capability=live; phiên đầu chỉ giữ min(maxCall, còn lại)', async () => {
  let now = new Date(T0);
  const live = fakeLive();
  const a = await makeApp(
    { ...BASE_ENV, LIVE_MAX_CALL_SECONDS: '300', LIVE_MAX_SECONDS_PER_DAY: '100' },
    { live, clock: () => now }
  );
  try {
    const g = await guest(a);
    await grantLive(a, g.headers, { at: now });
    let r = await sessionRequest(a, g.headers);
    assert.equal(r.statusCode, 200, r.body);
    let s = LiveSessionResponseSchema.parse(r.json());
    assert.equal(s.maxSeconds, 100);
    let e = await endRequest(a, g.headers, s.sessionId);
    assert.deepEqual(LiveEndResponseSchema.parse(e.json()), { usedSeconds: 30, remainingSeconds: 70 });

    r = await sessionRequest(a, g.headers);
    assert.equal(r.statusCode, 200, r.body);
    s = LiveSessionResponseSchema.parse(r.json());
    assert.equal(s.maxSeconds, 70);
    e = await endRequest(a, g.headers, s.sessionId);
    assert.deepEqual(LiveEndResponseSchema.parse(e.json()), { usedSeconds: 30, remainingSeconds: 40 });
    assert.equal(live.calls.length, 2);

    r = await sessionRequest(a, g.headers);
    assert.equal(r.statusCode, 429);
    assert.deepEqual(
      { error: r.json().error, capability: r.json().capability, resetAt: r.json().resetAt, scope: r.json().scope },
      { error: 'quota_exceeded', capability: 'live', resetAt: quotaResetAt(now), scope: undefined }
    );
    assert.equal(live.calls.length, 2);
    const st = LiveStatusResponseSchema.parse((await statusRequest(a, g.headers)).json());
    assert.equal(st.remainingSeconds, 40);
  } finally {
    await a.close();
  }
});

test('kết thúc ngay vẫn tính tối thiểu 30 giây; double end không hoàn hai lần; hết số phiên => 429 capability=live_session', async () => {
  let now = new Date(T0);
  const live = fakeLive();
  const a = await makeApp(
    { ...BASE_ENV, LIVE_MAX_SESSIONS_PER_DAY: '2', LIVE_MAX_SECONDS_PER_DAY: '1200' },
    { live, clock: () => now }
  );
  try {
    const g = await guest(a);
    await grantLive(a, g.headers, { at: now });
    const ends = [];
    for (let i = 0; i < 2; i++) {
      const r = await sessionRequest(a, g.headers);
      assert.equal(r.statusCode, 200, r.body);
      const s = LiveSessionResponseSchema.parse(r.json());
      now = new Date(now.getTime() + 5_000);
      const e = await a.inject({
        method: 'POST', url: `/v1/live/session/${s.sessionId}/end`, headers: g.headers, payload: { usedSeconds: 0 }
      });
      assert.equal(e.statusCode, 200, e.body);
      const e1 = LiveEndResponseSchema.parse(e.json());
      assert.equal(e1.usedSeconds, 30);
      const e2res = await endRequest(a, g.headers, s.sessionId);
      assert.deepEqual(LiveEndResponseSchema.parse(e2res.json()), e1);
      ends.push({ id: s.sessionId, result: e1 });
    }
    assert.equal(ends[0].result.remainingSeconds, 1170);
    assert.equal(ends[1].result.remainingSeconds, 1140);
    // double end sau đó vẫn y hệt, không hoàn thêm
    now = new Date(now.getTime() + 60_000);
    const again = await endRequest(a, g.headers, ends[1].id);
    assert.deepEqual(LiveEndResponseSchema.parse(again.json()), ends[1].result);

    const r3 = await sessionRequest(a, g.headers);
    assert.equal(r3.statusCode, 429);
    assert.equal(r3.json().error, 'quota_exceeded');
    assert.equal(r3.json().capability, 'live_session');
    assert.equal(r3.json().resetAt, quotaResetAt(now));
    const st = LiveStatusResponseSchema.parse((await statusRequest(a, g.headers)).json());
    assert.equal(st.remainingSeconds, 1140);
  } finally {
    await a.close();
  }
});

test('mint thất bại: hoàn giây + slot phiên, trả 503 live_unavailable, thử lại được ngay cả khi hạn mức phiên = 1', async () => {
  const now = new Date(T0);
  const live = fakeLive();
  const a = await makeApp(
    { ...BASE_ENV, LIVE_MAX_SESSIONS_PER_DAY: '1' },
    { live, clock: () => now }
  );
  try {
    const g = await guest(a);
    await grantLive(a, g.headers, { at: now });
    live.state.fail = new LlmProviderError(503, 'llm_busy', `bận ${API_KEY}`);
    let r = await sessionRequest(a, g.headers);
    assert.equal(r.statusCode, 503);
    assert.equal(r.json().error, 'live_unavailable');
    assert.equal(r.body.includes(API_KEY), false);
    let st = LiveStatusResponseSchema.parse((await statusRequest(a, g.headers)).json());
    assert.equal(st.remainingSeconds, 1200);

    live.state.fail = new Error(`lỗi ${TOKEN} ${API_KEY}`);
    r = await sessionRequest(a, g.headers);
    assert.equal(r.statusCode, 503);
    assert.equal(r.json().error, 'live_unavailable');
    assert.equal(r.body.includes(API_KEY), false);
    assert.equal(r.body.includes(TOKEN), false);
    st = LiveStatusResponseSchema.parse((await statusRequest(a, g.headers)).json());
    assert.equal(st.remainingSeconds, 1200);

    live.state.fail = null;
    r = await sessionRequest(a, g.headers);
    assert.equal(r.statusCode, 200, r.body);
    st = LiveStatusResponseSchema.parse((await statusRequest(a, g.headers)).json());
    assert.equal(st.remainingSeconds, 900, 'phiên thành công giữ 300 giây');
  } finally {
    await a.close();
  }
});

test('end sớm hoàn phần chưa dùng; quá expiresAt tính đủ reserved; double end trả cùng kết quả', async () => {
  let now = new Date(T0);
  const live = fakeLive();
  const a = await makeApp(BASE_ENV, { live, clock: () => now });
  try {
    const g = await guest(a);
    await grantLive(a, g.headers, { at: now });
    let r = await sessionRequest(a, g.headers);
    assert.equal(r.statusCode, 200, r.body);
    const s1 = LiveSessionResponseSchema.parse(r.json());
    assert.equal(s1.maxSeconds, 300);
    assert.equal(s1.expiresAt, new Date(T0.getTime() + 300_000).toISOString());
    let st = LiveStatusResponseSchema.parse((await statusRequest(a, g.headers)).json());
    assert.equal(st.remainingSeconds, 900, 'đang gọi vẫn giữ chỗ đủ reserved');

    now = new Date(T0.getTime() + 45_000);
    const e1 = await endRequest(a, g.headers, s1.sessionId);
    assert.equal(e1.statusCode, 200, e1.body);
    const res1 = LiveEndResponseSchema.parse(e1.json());
    assert.deepEqual(res1, { usedSeconds: 45, remainingSeconds: 1155 });
    st = LiveStatusResponseSchema.parse((await statusRequest(a, g.headers)).json());
    assert.equal(st.remainingSeconds, 1155);

    now = new Date(now.getTime() + 10_000);
    const e1again = await endRequest(a, g.headers, s1.sessionId);
    assert.deepEqual(LiveEndResponseSchema.parse(e1again.json()), res1);
    st = LiveStatusResponseSchema.parse((await statusRequest(a, g.headers)).json());
    assert.equal(st.remainingSeconds, 1155);

    // Phiên mới rồi để quá expiresAt: tính đủ reserved, không hoàn
    r = await sessionRequest(a, g.headers);
    assert.equal(r.statusCode, 200, r.body);
    const s2 = LiveSessionResponseSchema.parse(r.json());
    now = new Date(new Date(s2.expiresAt).getTime() + 1_000);
    const e2 = await endRequest(a, g.headers, s2.sessionId);
    assert.equal(e2.statusCode, 200, e2.body);
    assert.deepEqual(LiveEndResponseSchema.parse(e2.json()), { usedSeconds: 300, remainingSeconds: 855 });
    now = new Date(now.getTime() + 30_000);
    const e2again = await endRequest(a, g.headers, s2.sessionId);
    assert.deepEqual(LiveEndResponseSchema.parse(e2again.json()), { usedSeconds: 300, remainingSeconds: 855 });
    st = LiveStatusResponseSchema.parse((await statusRequest(a, g.headers)).json());
    assert.equal(st.remainingSeconds, 855);
  } finally {
    await a.close();
  }
});

test('heartbeat 204; quá 3 nhịp bị tự kết thúc theo lastBeat + 3×heartbeat; heartbeat sau đó 404', async () => {
  let now = new Date(T0);
  const live = fakeLive();
  const a = await makeApp(BASE_ENV, { live, clock: () => now });
  try {
    const g = await guest(a);
    await grantLive(a, g.headers, { at: now });
    let r = await sessionRequest(a, g.headers);
    assert.equal(r.statusCode, 200, r.body);
    const s1 = LiveSessionResponseSchema.parse(r.json());

    now = new Date(T0.getTime() + 10_000);
    const hb = await heartbeatRequest(a, g.headers, s1.sessionId);
    assert.equal(hb.statusCode, 204);
    assert.equal(hb.body, '');

    // vắng > 3 nhịp (20 s × 3 = 60 s) kể từ lần heartbeat cuối
    now = new Date(T0.getTime() + 70_000 + 1_000);
    const e1 = await endRequest(a, g.headers, s1.sessionId);
    assert.equal(e1.statusCode, 200, e1.body);
    assert.deepEqual(LiveEndResponseSchema.parse(e1.json()), { usedSeconds: 70, remainingSeconds: 1130 });
    const lateHb = await heartbeatRequest(a, g.headers, s1.sessionId);
    assert.equal(lateHb.statusCode, 404);

    // Phiên mới không heartbeat: heartbeat đến sau 61 s => tự đóng (dùng 60), trả 404
    r = await sessionRequest(a, g.headers);
    assert.equal(r.statusCode, 200, r.body);
    const s2 = LiveSessionResponseSchema.parse(r.json());
    now = new Date(now.getTime() + 61_000);
    const hb2 = await heartbeatRequest(a, g.headers, s2.sessionId);
    assert.equal(hb2.statusCode, 404);
    const e2 = await endRequest(a, g.headers, s2.sessionId);
    assert.equal(e2.statusCode, 200, e2.body);
    assert.deepEqual(LiveEndResponseSchema.parse(e2.json()), { usedSeconds: 60, remainingSeconds: 1070 });
    const st = LiveStatusResponseSchema.parse((await statusRequest(a, g.headers)).json());
    assert.equal(st.remainingSeconds, 1070);
  } finally {
    await a.close();
  }
});

test('một phiên mở mỗi người: phiên mới đóng phiên cũ ở reserved (không hoàn)', async () => {
  let now = new Date(T0);
  const live = fakeLive();
  const a = await makeApp(BASE_ENV, { live, clock: () => now });
  try {
    const g = await guest(a);
    await grantLive(a, g.headers, { at: now });
    let r = await sessionRequest(a, g.headers);
    assert.equal(r.statusCode, 200, r.body);
    const a1 = LiveSessionResponseSchema.parse(r.json());
    now = new Date(now.getTime() + 10_000);
    r = await sessionRequest(a, g.headers);
    assert.equal(r.statusCode, 200, r.body);
    const b1 = LiveSessionResponseSchema.parse(r.json());
    assert.notEqual(a1.sessionId, b1.sessionId);

    const eOld = await endRequest(a, g.headers, a1.sessionId);
    assert.equal(eOld.statusCode, 200, eOld.body);
    assert.deepEqual(LiveEndResponseSchema.parse(eOld.json()), { usedSeconds: 300, remainingSeconds: 900 });

    now = new Date(now.getTime() + 5_000);
    const eB = await endRequest(a, g.headers, b1.sessionId);
    assert.equal(eB.statusCode, 200, eB.body);
    assert.deepEqual(LiveEndResponseSchema.parse(eB.json()), { usedSeconds: 30, remainingSeconds: 870 });
    const eOldAgain = await endRequest(a, g.headers, a1.sessionId);
    assert.deepEqual(LiveEndResponseSchema.parse(eOldAgain.json()), { usedSeconds: 300, remainingSeconds: 900 });
  } finally {
    await a.close();
  }
});

test('trần toàn cục giây gọi: hết trần => 429 quota_exceeded scope=global capability=live; hoàn trả trần khi end sớm', async () => {
  let now = new Date(T0);
  const clock = () => now;
  const quotaStore = new InMemoryQuotaStore(clock);
  const globalQuotaStore = new InMemoryGlobalQuotaStore(clock);
  const live = fakeLive();
  const a = await makeApp(
    { ...BASE_ENV, GLOBAL_MAX_LIVE_SECONDS_PER_DAY: '400', MAX_LLM_TOKENS_PER_DAY: '1000' },
    { live, clock, quotaStore, globalQuotaStore }
  );
  try {
    const u1 = await guest(a);
    const u2 = await guest(a);
    await grantLive(a, u1.headers, { at: now });
    await grantLive(a, u2.headers, { at: now });

    let r = await sessionRequest(a, u1.headers);
    assert.equal(r.statusCode, 200, r.body);
    const s1 = LiveSessionResponseSchema.parse(r.json());
    assert.equal(await globalQuotaStore.get('live'), 300);
    assert.equal(await globalQuotaStore.get('live_session'), 1);

    r = await sessionRequest(a, u2.headers);
    assert.equal(r.statusCode, 429);
    assert.equal(r.json().error, 'quota_exceeded');
    assert.equal(r.json().capability, 'live');
    assert.equal(r.json().scope, 'global');
    assert.equal(r.json().resetAt, quotaResetAt(now));
    assert.equal(await quotaStore.get(u2.body.userId, 'live'), 0, 'hoàn giây đã trừ khi trần chung từ chối');
    assert.equal(await quotaStore.get(u2.body.userId, 'live_session'), 0, 'hoàn cả slot phiên');
    assert.equal(await globalQuotaStore.get('live_session'), 1);

    now = new Date(now.getTime() + 5_000);
    const e1 = await endRequest(a, u1.headers, s1.sessionId);
    assert.deepEqual(LiveEndResponseSchema.parse(e1.json()), { usedSeconds: 30, remainingSeconds: 1170 });
    assert.equal(await globalQuotaStore.get('live'), 30, 'end sớm hoàn trần chung theo ngày đã trừ');

    r = await sessionRequest(a, u2.headers);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(await globalQuotaStore.get('live'), 330);
  } finally {
    await a.close();
  }
});

test('khách theo GUEST_QUOTA_FACTOR: giây/ngày và số phiên/ngày = factor × tài khoản; max call giữ nguyên', async () => {
  let now = new Date(T0);
  const live = fakeLive();
  const a = await makeApp(
    { ...BASE_ENV, GUEST_QUOTA_FACTOR: '0.5' },
    { live, clock: () => now }
  );
  try {
    const g = await guest(a);
    await grantLive(a, g.headers, { at: now });
    let st = LiveStatusResponseSchema.parse((await statusRequest(a, g.headers)).json());
    assert.equal(st.enabled, true);
    assert.equal(st.remainingSeconds, 600);
    assert.equal(st.maxCallSeconds, 300);
    for (let i = 0; i < 6; i++) {
      const r = await sessionRequest(a, g.headers);
      assert.equal(r.statusCode, 200, r.body);
      const s = LiveSessionResponseSchema.parse(r.json());
      assert.equal(s.maxSeconds, 300);
      const e = await endRequest(a, g.headers, s.sessionId);
      assert.equal(e.statusCode, 200, e.body);
      assert.equal(LiveEndResponseSchema.parse(e.json()).usedSeconds, 30);
    }
    st = LiveStatusResponseSchema.parse((await statusRequest(a, g.headers)).json());
    assert.equal(st.remainingSeconds, 420);
    const over = await sessionRequest(a, g.headers);
    assert.equal(over.statusCode, 429);
    assert.equal(over.json().capability, 'live_session');
  } finally {
    await a.close();
  }
});

test('khởi động lại: phiên trong RAM mất nhưng phần reserved đã trừ vẫn được tính (không hoàn)', async () => {
  const now = new Date(T0);
  const clock = () => now;
  const db = createDbProvider({ PGLITE_DIR: 'memory://' });
  try {
    const a = await makeApp(BASE_ENV, { db, live: fakeLive(), clock });
    const g = await guest(a);
    await grantLive(a, g.headers, { at: now });
    const r = await sessionRequest(a, g.headers);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(LiveSessionResponseSchema.parse(r.json()).maxSeconds, 300);
    await a.close();

    const b = await makeApp(BASE_ENV, { db, live: fakeLive(), clock });
    try {
      const st = LiveStatusResponseSchema.parse((await statusRequest(b, g.headers)).json());
      assert.equal(st.remainingSeconds, 900);
      const rOld = await endRequest(b, g.headers, LiveSessionResponseSchema.parse(r.json()).sessionId);
      assert.equal(rOld.statusCode, 404);
    } finally {
      await b.close();
    }
  } finally {
    await db.close();
  }
});

test('phiên người khác hoặc id không tồn tại => 404; không lộ token/khóa trong log và phản hồi lỗi', async () => {
  const now = new Date(T0);
  let logs = '';
  const stream = { write(chunk) { logs += String(chunk); return true; } };
  let mode = 'ok';
  const fetchFake = async () => {
    if (mode === 'ok') return new Response(JSON.stringify({ name: TOKEN }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (mode === 'http') return new Response(`lỗi ${API_KEY} ${TOKEN}`, { status: 403 });
    throw new Error(`mạng ${API_KEY} ${TOKEN}`);
  };
  const a = await makeApp(BASE_ENV, { clock: () => now, liveFetch: fetchFake, logger: { level: 'trace', stream } });
  try {
    const g1 = await guest(a);
    const g2 = await guest(a);
    await grantLive(a, g1.headers, { at: now });
    await grantLive(a, g2.headers, { at: now });
    const r = await sessionRequest(a, g1.headers);
    assert.equal(r.statusCode, 200, r.body);
    const s = LiveSessionResponseSchema.parse(r.json());
    assert.equal(s.token, TOKEN);

    assert.equal((await heartbeatRequest(a, g2.headers, s.sessionId)).statusCode, 404);
    assert.equal((await endRequest(a, g2.headers, s.sessionId)).statusCode, 404);
    assert.equal((await endRequest(a, g2.headers, randomUUID())).statusCode, 404);
    assert.equal((await heartbeatRequest(a, g2.headers, 'không-phải-uuid')).statusCode, 404);

    // Mint thất bại qua HTTP (thân lỗi có khóa/token) và lỗi mạng (message có khóa/token)
    for (const failMode of ['http', 'net']) {
      mode = failMode;
      const fail = await sessionRequest(a, g1.headers);
      assert.equal(fail.statusCode, 503);
      assert.equal(fail.json().error, 'live_unavailable');
      assert.equal(fail.body.includes(API_KEY), false);
      assert.equal(fail.body.includes(TOKEN), false);
      assert.equal(fail.body.includes('auth_tokens'), false);
    }
    assert.equal(logs.includes(API_KEY), false, 'log không chứa khóa API');
    assert.ok(logs.length > 0, 'đã bắt log thực tế');
    assert.equal(logs.includes(TOKEN), false, 'log không chứa token tạm');
    assert.equal(logs.includes('auth_tokens/'), false, 'log không chứa auth_tokens');
  } finally {
    await a.close();
  }
});

// ---------- /live/words ----------
test('/live/words: lọc tối đa 6 từ xuất hiện nguyên văn trong lời assistant, trừ token như summarize', async () => {
  const now = new Date(T0);
  const userText = 'Tôi thích phở bò và mưa nắng.';
  const assistantText = `${'Cà phê'.normalize('NFD')}, bánh mì, phở, trà, sách và bút là các từ mình học hôm nay nhé.`;
  const candidates = [
    { vi: 'cà phê', en: 'coffee' },
    { vi: 'CÀ PHÊ', en: 'coffee again' },
    { vi: 'hê', en: 'partial match' },
    { vi: 'bánh mì', en: 'bread' },
    { vi: 'phở', en: 'noodle soup' },
    { vi: 'trà', en: 'tea' },
    { vi: 'sách', en: 'book' },
    { vi: 'bút', en: 'pen' },
    { vi: 'học', en: 'study' },
    { vi: 'mưa', en: 'rain' },
    { vi: 'nắng', en: 'sunny' },
    { vi: 'xe đạp', en: 'bicycle' },
    { vi: 'Cà Phê', en: 'coffee again' }
  ];
  const llm = okWordsLlm(candidates);
  const a = await makeApp(BASE_ENV, { llm, live: fakeLive(), clock: () => now });
  try {
    const g = await guest(a);
    await grantLive(a, g.headers, { at: now });
    const r = await wordsRequest(a, g.headers, [
      { role: 'user', text: userText },
      { role: 'assistant', text: assistantText }
    ]);
    assert.equal(r.statusCode, 200, r.body);
    const body = LiveWordsResponseSchema.parse(r.json());
    assert.deepEqual(body.newWords, [
      { vi: 'cà phê', en: 'coffee' },
      { vi: 'bánh mì', en: 'bread' },
      { vi: 'phở', en: 'noodle soup' },
      { vi: 'trà', en: 'tea' },
      { vi: 'sách', en: 'book' },
      { vi: 'bút', en: 'pen' }
    ]);
    assert.equal(body.newWords.length, 6);
    assert.equal(llm.calls.length, 1);
    assert.equal(llm.calls[0].turns[0].role, 'user');
    assert.match(llm.calls[0].turns[0].parts[0].text, /assistant/i);
    assert.match(llm.calls[0].system, /assistant/i);
    const expectedTokens = Math.ceil((userText.length + assistantText.length) / 3) + 500;
    const q = await a.inject({ method: 'GET', url: '/v1/quota', headers: g.headers });
    assert.equal(q.statusCode, 200);
    assert.equal(q.json().llmTokens.used, expectedTokens);
    assert.equal(r.headers['x-ai-provider'], 'fake:llm');
  } finally {
    await a.close();
  }
});

test('/live/words: AI lỗi/sai Zod hoặc thiếu LLM => 503; hoàn token và chặn body quá giới hạn', async () => {
  const now = new Date(T0);
  let mode = 'busy';
  const calls = [];
  const flaky = {
    name: 'flaky',
    async generateJson(req) {
      calls.push(req);
      if (mode === 'busy') throw new LlmProviderError(503, 'llm_busy', 'bận');
      if (mode === 'bad') return { json: { sai: true }, tokens: 999, provider: 'flaky:x' };
      return { json: { newWords: [{ vi: 'chào', en: 'hello' }] }, tokens: 999, provider: 'flaky:x' };
    }
  };
  const a = await makeApp(BASE_ENV, { llm: flaky, live: fakeLive(), clock: () => now });
  try {
    const g = await guest(a);
    await grantLive(a, g.headers, { at: now });
    const turns = [{ role: 'assistant', text: 'Xin chào bạn' }];

    let r = await wordsRequest(a, g.headers, turns);
    assert.equal(r.statusCode, 503);
    assert.equal(r.json().error, 'live_unavailable');
    let q = await a.inject({ method: 'GET', url: '/v1/quota', headers: g.headers });
    assert.equal(q.json().llmTokens.used, 0, 'lỗi AI hoàn token');

    mode = 'bad';
    r = await wordsRequest(a, g.headers, turns);
    assert.equal(r.statusCode, 503);
    assert.equal(r.json().error, 'live_unavailable');
    q = await a.inject({ method: 'GET', url: '/v1/quota', headers: g.headers });
    assert.equal(q.json().llmTokens.used, 0, 'JSON sai Zod hoàn token');

    mode = 'good';
    r = await wordsRequest(a, g.headers, turns);
    assert.equal(r.statusCode, 200, r.body);
    const estimated = Math.ceil(turns[0].text.length / 3) + 500;
    q = await a.inject({ method: 'GET', url: '/v1/quota', headers: g.headers });
    assert.equal(q.json().llmTokens.used, 999 > estimated ? 999 : estimated, 'token thật > ước lượng được cộng bù');

    const tooMany = Array.from({ length: 61 }, () => ({ role: 'assistant', text: 'a' }));
    r = await wordsRequest(a, g.headers, tooMany);
    assert.equal(r.statusCode, 400);
    assert.equal(r.json().error, 'invalid_request');
    r = await wordsRequest(a, g.headers, [{ role: 'assistant', text: 'x'.repeat(501) }]);
    assert.equal(r.statusCode, 400);
  } finally {
    await a.close();
  }

  const noLlm = await makeApp(BASE_ENV, { llm: null, live: fakeLive(), clock: () => now });
  try {
    const g = await guest(noLlm);
    await grantLive(noLlm, g.headers, { at: now });
    const r = await wordsRequest(noLlm, g.headers, [{ role: 'assistant', text: 'Xin chào' }]);
    assert.equal(r.statusCode, 503);
    assert.equal(r.json().error, 'live_unavailable');
  } finally {
    await noLlm.close();
  }

});

test('hai yêu cầu xin phiên cùng lúc chỉ giữ được một lượt khi trần người dùng là một', async () => {
  const live = fakeLive();
  const a = await makeApp({ ...BASE_ENV, LIVE_MAX_SESSIONS_PER_DAY: '1' }, { live, clock: () => T0 });
  try {
    const g = await guest(a);
    await grantLive(a, g.headers);
    const results = await Promise.all([sessionRequest(a, g.headers), sessionRequest(a, g.headers)]);
    assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 429]);
    assert.equal(live.calls.length, 1);
    assert.equal((await statusRequest(a, g.headers)).json().remainingSeconds, 900);
  } finally {
    await a.close();
  }
});

test('Live kế thừa giới hạn theo phút và kiểm tra thân yêu cầu', async () => {
  const live = fakeLive();
  const a = await makeApp({ ...BASE_ENV, RATE_LIMIT_PER_MINUTE: '2' }, { live, clock: () => T0 });
  try {
    const g = await guest(a);
    await grantLive(a, g.headers);
    const invalid = await sessionRequest(a, g.headers, { video: 'false' });
    assert.equal(invalid.statusCode, 400);
    assert.equal(invalid.json().error, 'invalid_request');
    assert.equal(live.calls.length, 0);
    const limited = await statusRequest(a, g.headers);
    assert.equal(limited.statusCode, 429);
    assert.notEqual(limited.json().error, 'quota_exceeded');
  } finally {
    await a.close();
  }
});

test('timer tự chốt mất nhịp, hoàn đúng ngày cũ cho cả hai kho', async () => {
  let now = new Date('2026-12-23T16:59:50Z');
  const day = quotaDay(now);
  const clock = () => now;
  const db = createDbProvider({ PGLITE_DIR: 'memory://' });
  const quotaStore = new DbQuotaStore(db, clock);
  const globalQuotaStore = new DbGlobalQuotaStore(db, clock);
  const a = await makeApp(BASE_ENV, { db, clock, quotaStore, globalQuotaStore, live: fakeLive() });
  try {
    const g = await guest(a);
    await grantLive(a, g.headers, { at: now });
    const response = await sessionRequest(a, g.headers);
    assert.equal(response.statusCode, 200, response.body);
    const { sessionId } = response.json();
    now = new Date('2026-12-23T17:00:51Z');
    await quotaStore.tryConsume(g.body.userId, 'live', 100, 1200);
    await globalQuotaStore.tryConsume('live', 100, 7200);
    for (let i = 0; i < 20 && await globalQuotaStore.get('live', day) !== 60; i++) await delay(100);
    assert.equal(await quotaStore.get(g.body.userId, 'live', day), 60);
    assert.equal(await globalQuotaStore.get('live', day), 60);
    assert.equal(await quotaStore.get(g.body.userId, 'live'), 100);
    assert.equal(await globalQuotaStore.get('live'), 100);
    assert.equal((await heartbeatRequest(a, g.headers, sessionId)).statusCode, 404);
    assert.equal((await endRequest(a, g.headers, sessionId)).json().usedSeconds, 60);

    const next = await sessionRequest(a, g.headers);
    assert.equal(next.statusCode, 200, next.body);
    await (await db.get()).delete(schema.users).where(eq(schema.users.id, g.body.userId));
    now = new Date(now.getTime() + 61_000);
    for (let i = 0; i < 20 && await globalQuotaStore.get('live') !== 160; i++) await delay(100);
    assert.equal(await quotaStore.get(g.body.userId, 'live'), 0);
    assert.equal(await globalQuotaStore.get('live'), 160);
  } finally {
    await a.close();
    await db.close();
  }
});

test('lỗi hoàn giây không làm hỏng end, cũng không hoàn lần hai', async () => {
  const quotaStore = new InMemoryQuotaStore(() => T0);
  let refunds = 0;
  quotaStore.refund = () => { refunds++; throw new Error('DB bận'); };
  const a = await makeApp(BASE_ENV, { quotaStore, clock: () => T0, live: fakeLive() });
  try {
    const g = await guest(a);
    await grantLive(a, g.headers);
    const response = await sessionRequest(a, g.headers);
    assert.equal(response.statusCode, 200, response.body);
    const { sessionId } = response.json();
    const first = await endRequest(a, g.headers, sessionId);
    assert.equal(first.statusCode, 200, first.body);
    assert.equal(first.json().usedSeconds, 30);
    assert.deepEqual((await endRequest(a, g.headers, sessionId)).json(), first.json());
    assert.equal(refunds, 1);
  } finally {
    await a.close();
  }
});
