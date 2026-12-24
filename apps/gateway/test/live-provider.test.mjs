import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import test from 'node:test';
import { loadConfig } from '../dist/config.js';
import { GeminiLiveProvider } from '../dist/providers/live.js';

const apiKey = 'khoa-api-gia';
const token = 'auth_tokens/khoa-tam-gia';
const options = {
  systemInstruction: 'Nói tiếng Việt.',
  voice: 'Kore',
  expiresAt: new Date('2026-12-23T00:05:00Z'),
  newSessionExpiresAt: new Date('2026-12-23T00:01:00Z')
};
const provider = (fetchImpl, timeoutMs = 5000) =>
  new GeminiLiveProvider(apiKey, 'gemini-4-live', timeoutMs, fetchImpl);

test('Cấu hình Live có giá trị mặc định và chấp nhận hạn mức 0', () => {
  const env = { NODE_ENV: 'test' };
  const defaults = loadConfig(env);
  assert.equal(defaults.LIVE_CALL_ENABLED, false);
  assert.equal(defaults.LIVE_MODEL, 'gemini-4-live');
  assert.equal(defaults.LIVE_VOICE, 'Kore');
  assert.equal(defaults.LIVE_HEARTBEAT_SECONDS, 20);
  const limits = {
    LIVE_MAX_CALL_SECONDS: 300,
    LIVE_MAX_SECONDS_PER_DAY: 1200,
    GLOBAL_MAX_LIVE_SECONDS_PER_DAY: 7200,
    LIVE_MAX_SESSIONS_PER_DAY: 12
  };
  for (const [key, value] of Object.entries(limits)) {
    assert.equal(defaults[key], value);
    assert.equal(loadConfig({ ...env, [key]: '0' })[key], 0);
  }
  assert.equal(loadConfig({ ...env, LIVE_CALL_ENABLED: 'true' }).LIVE_CALL_ENABLED, true);
});

test('Live: cấp khóa một lần với cấu hình cố định', async () => {
  let request;
  const live = provider(async (url, init) => {
    request = { url, init };
    return Response.json({ name: token });
  });
  assert.deepEqual(await live.mint(options), {
    token,
    model: 'gemini-4-live',
    url: 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained'
  });
  const { url, init } = request;
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/auth_tokens');
  assert.equal(init.method, 'POST');
  assert.equal(new Headers(init.headers).get('x-goog-api-key'), apiKey);
  assert.equal(new Headers(init.headers).get('content-type'), 'application/json');
  assert.deepEqual(JSON.parse(init.body), {
    uses: 1,
    expireTime: options.expiresAt.toISOString(),
    newSessionExpireTime: options.newSessionExpiresAt.toISOString(),
    bidiGenerateContentSetup: {
      model: 'models/gemini-4-live',
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } }
      },
      systemInstruction: { parts: [{ text: options.systemInstruction }] },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      contextWindowCompression: { slidingWindow: {} },
      sessionResumption: {}
    }
  });
});

function errorWithoutSecrets(error) {
  const details = inspect(error, { depth: null, showHidden: true });
  return !details.includes(apiKey) && !details.includes(token);
}

test('Live: phản hồi sai khuôn và lỗi upstream không lộ khóa', async () => {
  for (const body of [token, JSON.stringify({ token }), JSON.stringify({ name: 'auth_tokens/' })]) {
    await assert.rejects(provider(async () => new Response(body)).mint(options),
      (error) => error.code === 'llm_bad_output' && errorWithoutSecrets(error));
  }
  await assert.rejects(provider(async () => new Response(apiKey + token, { status: 503 })).mint(options),
    errorWithoutSecrets);
  await assert.rejects(provider(async () => { throw new Error(apiKey + token); }).mint(options),
    errorWithoutSecrets);
});

test('Live: hết thời gian cấp khóa khi đang đọc phản hồi', { timeout: 1000 }, async () => {
  // Giữ vòng lặp chạy để tín hiệu timeout của Node có thể phát.
  const keepAlive = setTimeout(() => {}, 1000);
  try {
    const live = provider(async (_url, { signal }) => ({
      ok: true,
      json: () => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      })
    }), 10);
    await assert.rejects(live.mint(options),
      (error) => error.code === 'llm_timeout' && error.statusCode === 504 && errorWithoutSecrets(error));
  } finally {
    clearTimeout(keepAlive);
  }
});
