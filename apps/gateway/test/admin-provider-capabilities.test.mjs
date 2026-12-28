import test from 'node:test';
import assert from 'node:assert/strict';
import { bearer, createAdmin, enrollFully, makeAdminApp, registerUser } from './admin-helpers.mjs';

const ranProvider = () => assert.fail('Reporting provider configuration must not invoke a provider');
const allMissing = {
  mailConfigured: false, googleConfigured: false, tutorConfigured: false, visionConfigured: false,
  sttConfigured: false, sttConsent4Configured: false, learnerTtsConfigured: false, contentTtsConfigured: false,
  liveConfigured: false, pushConfigured: false, turnConfigured: false, aiImportConfigured: false
};
const absent = { llm: null, vision: null, stt: null, sttConsent4: null, identity: null };

async function setup(t, env, options) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ranProvider();
  let ctx;
  // Keep the deny guard in place through server shutdown as well as requests.
  t.after(async () => {
    try { await ctx?.close(); }
    finally { globalThis.fetch = realFetch; }
  });
  ctx = await makeAdminApp({ CHAT_ENABLED: 'true', TTS_PROVIDER: 'none', CONTENT_TTS_PROVIDER: 'none', ...env }, options);
  await createAdmin(ctx, 'provider.owner');
  await createAdmin(ctx, 'provider.support', 'support');
  const { accessToken: owner } = await enrollFully(ctx, 'provider.owner');
  const { accessToken: support } = await enrollFully(ctx, 'provider.support');
  const learner = await registerUser(ctx, 'provider.learner');
  const req = (method, token, payload) => ctx.app.inject({ method, url: '/admin/v1/settings', headers: token ? bearer(token) : {}, payload });
  return { req, owner, support, learner: learner.appAccessToken };
}

test('owner reads real absent capabilities, not optimistic AI switches; log push and STUN-only do not count', async t => {
  const { req, owner, support, learner } = await setup(t, {
    TURN_PROVIDER: 'static', TURN_STATIC_URLS: 'stun:stun.example.test:3478'
  }, { ...absent, push: { provider: { name: 'log', send: ranProvider } } });
  assert.equal((await req('GET')).statusCode, 401);
  assert.equal((await req('GET', learner)).statusCode, 401);
  assert.equal((await req('GET', support)).statusCode, 403);
  const res = await req('GET', owner);
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.headers['cache-control'], 'no-store');
  const data = res.json();
  assert.deepEqual(data.providers, allMissing);
  // Existing feature permission and fallback behavior are independent, unchanged.
  assert.equal(data.ceilings.tutor, true);
  assert.equal(data.ceilings.stt, true);
  assert.equal(data.ceilings.vision, true);
  assert.equal(data.effective.tutor, true);
  const denied = await req('PUT', owner, { providers: { sttConfigured: true } });
  assert.equal(denied.statusCode, 400, denied.body);
  assert.deepEqual((await req('GET', owner)).json().providers, allMissing);
});

test('partial real configured objects: dedicated STT, content-only TTS, real push instance and relay; no credential/model/provider identifiers', async t => {
  // Synthetic configuration string, deliberately never used for a provider call.
  const syntheticKey = 'AIzaSYNTHETIC_ONLY_0123456789abcdef';
  const { req, owner } = await setup(t, {
    GEMINI_API_KEY: syntheticKey, LIVE_CALL_ENABLED: 'true',
    CONTENT_TTS_PROVIDER: 'gemini', CONTENT_AI_IMPORT_ENABLED: 'true',
    TURN_PROVIDER: 'static', TURN_STATIC_URLS: 'turn:relay.example.test:3478',
    TURN_STATIC_USER: 'private-test-relay-user', TURN_STATIC_CREDENTIAL: 'private-test-relay-credential'
  }, {
    ...absent,
    sttConsent4: { name: 'private-test-stt', transcribe: ranProvider },
    live: { name: 'private-test-live', mint: ranProvider },
    push: { provider: { name: 'private-test-push', send: ranProvider } },
    calls: { fetch: ranProvider },
    liveFetch: ranProvider
  });
  const response = await req('GET', owner);
  assert.equal(response.statusCode, 200, response.body);
  const expected = { ...allMissing, sttConsent4Configured: true, contentTtsConfigured: true, liveConfigured: true, pushConfigured: true, turnConfigured: true };
  assert.deepEqual(response.json().providers, expected);
  for (const sensitive of [syntheticKey, 'private-test-stt', 'private-test-live', 'private-test-push', 'relay.example.test', 'private-test-relay-user', 'private-test-relay-credential']) {
    assert.equal(response.body.includes(sensitive), false);
  }
  assert.ok(Object.values(response.json().providers).every(v => typeof v === 'boolean'));
  const paused = await req('PUT', owner, { liveCall: false, tts: false, push: false });
  assert.equal(paused.statusCode, 200, paused.body);
  assert.deepEqual(paused.json().providers, expected);
  assert.equal(paused.json().effective.liveCall, false);
  assert.equal(paused.json().effective.tts, false);
  assert.equal(paused.json().effective.push, false);
});

test('actual authoring service and text/vision/STT/learner providers are separately configured, with no remote invocation', async t => {
  const llm = { name: 'private-test-llm', generateJson: ranProvider };
  const tts = { name: 'private-test-tts', model: 'private-test-model', voice: 'private-test-voice', promptVersion: 'private-test-prompt', synthesize: ranProvider };
  const { req, owner } = await setup(t, { CONTENT_AI_IMPORT_ENABLED: 'true' }, {
    ...absent, llm, vision: { name: 'private-test-vision', generateJson: ranProvider }, stt: { name: 'private-test-stt', transcribe: ranProvider }, tts
  });
  const res = await req('GET', owner);
  assert.equal(res.statusCode, 200, res.body);
  assert.deepEqual(res.json().providers, {
    ...allMissing, tutorConfigured: true, visionConfigured: true, sttConfigured: true,
    learnerTtsConfigured: true, contentTtsConfigured: true, aiImportConfigured: true
  });
  assert.equal(res.body.includes('private-test-'), false);
});
