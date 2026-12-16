import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeWav } from '@vietlearning/audio-dsp';
import { aiBoundary, externalAiAllowed } from '../dist/providers/boundary.js';
import { FileAudioStore } from '../dist/services/tts/audioStore.js';
import { ttsCacheKey } from '../dist/cache/TTSCacheProxy.js';
import { loadConfig } from '../dist/config.js';
import { guest, makeApp } from './helpers.mjs';

const secret = () => randomBytes(24).toString('hex');
const live = () => ({
  NODE_ENV: 'production', HOST: 'localhost', PGLITE_DIR: 'memory://', AUTH_REQUIRED: 'true',
  JWT_SECRET: secret(), AUTH_OTP_PEPPER: secret(), AUDIT_IP_SALT: secret(),
  GEMINI_API_KEY: secret(), GROQ_API_KEY: secret(), OPENROUTER_API_KEY: secret(),
  TTS_PROVIDER: 'openai-compatible', TTS_BASE_URL: 'https://example.invalid/v1', CONTENT_TTS_PROVIDER: 'same',
  CONTENT_AI_IMPORT_ENABLED: 'true', AI_DEV_EXTERNAL_ENABLED: 'true'
});

test('policy mặc định khóa nguồn ngoài, chỉ dev loopback bật riêng; production luôn khóa', () => {
  assert.equal(aiBoundary(loadConfig(live())), 'local-v1');
  assert.equal(externalAiAllowed(loadConfig(live())), false);
  assert.equal(externalAiAllowed(loadConfig({ GEMINI_API_KEY: secret() })), false);
  assert.equal(externalAiAllowed(loadConfig({ HOST: 'localhost', GEMINI_API_KEY: secret() })), false);
  assert.equal(externalAiAllowed(loadConfig({ HOST: 'localhost', AI_DEV_EXTERNAL_ENABLED: 'true' })), true);
  assert.equal(externalAiAllowed(loadConfig({ HOST: '0.0.0.0', AI_DEV_EXTERNAL_ENABLED: 'true' })), false);
});

test('production: 0 kết nối ngoài, chặn media trước parse; giữ học mẫu, chấm cao độ và tệp sẵn, 0 quota mẫu', async (t) => {
  let connections = 0;
  const denied = () => { connections++; throw new Error('network disabled during test'); };
  t.mock.method(globalThis, 'fetch', denied);
  t.mock.method(Socket.prototype, 'connect', denied);
  const dir = await mkdtemp(join(tmpdir(), 'cutit-ai-boundary-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const a = await makeApp({ ...live(), TTS_AUDIO_DIR: dir, BLOB_DIR: join(dir, 'blob') }, {
    llm: { generateJson: denied }, stt: { transcribe: denied }, vision: { generateJson: denied }, tts: { synthesize: denied }
  });
  t.after(() => a.close());
  const cap = await a.inject({ url: '/v1/app/ai-boundary' });
  assert.equal(cap.headers['cache-control'], 'no-store');
  assert.deepEqual(cap.json(), { mode: 'local-v1' });
  const { headers } = await guest(a);
  const inject = (url, payload, more = {}) => a.inject({ url, headers: { ...headers, ...more }, payload, method: 'POST' });
  for (const url of ['/v1/vision/label', '/v1/speech/transcribe']) {
    const blocked = await inject(url, '{broken JSON', { 'content-type': 'application/json' });
    assert.equal(blocked.statusCode, 503);
    assert.equal(blocked.json().error, 'external_ai_disabled');
  }
  const message = { sessionId: randomUUID(), userText: 'xin chào', scenarioId: 'sc5' };
  for (const body of [{ mode: 'call' }, { imageBase64: '/9j/4AAA' }, { userAudioBase64: 'AAAA' }]) {
    assert.equal((await inject('/v1/chat/turn', { ...message, ...body })).json().error, 'external_ai_disabled');
  }
  assert.equal((await inject('/v1/chat/summarize', { sessionId: message.sessionId, history: [{ role: 'user', text: 'xin chào' }] })).json().error, 'external_ai_disabled');
  const stream = await inject('/v1/ai-local/chat/turn', message, { accept: 'text/event-stream' });
  assert.equal(stream.statusCode, 200);
  const done = stream.body.split('\n\n').filter(Boolean).map((record) => JSON.parse(record.slice(6))).find((x) => x.type === 'done');
  assert.equal(done.mock, true);
  assert.equal(done.remaining, undefined);
  assert.ok(done.reply);
  assert.equal((await inject('/v1/ai-local/culture/ask', { question: 'chào hỏi', language: 'vi' })).statusCode, 200);
  assert.equal((await inject('/v1/chat/turn', message)).statusCode, 200);
  assert.equal((await inject('/v1/culture/ask', { question: 'chào hỏi', language: 'vi' })).statusCode, 200);
  for (const path of ['/v1/ai-local/vision/label', '/v1/ai-local/speech/transcribe']) {
    assert.equal((await inject(path, {})).statusCode, 404);
  }
  const bytes = Buffer.from(encodeWav(new Float32Array(3200), 16000));
  const boundary = 'cutit-synthetic';
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\ncontent-disposition: form-data; name="expectedText"\r\n\r\nxin chào\r\n--${boundary}\r\ncontent-disposition: form-data; name="audio"; filename="s.wav"\r\ncontent-type: audio/wav\r\n\r\n`),
    bytes, Buffer.from(`\r\n--${boundary}--\r\n`)
  ]);
  const assess = await inject('/v1/ai-local/speech/assess', payload, { 'content-type': 'multipart/form-data; boundary=' + boundary });
  assert.equal(assess.statusCode, 200);
  assert.equal(assess.json().mock, true);
  assert.equal(assess.json().words.length, 2);
  assert.equal((await inject('/v1/speech/assess', payload, { 'content-type': 'multipart/form-data; boundary=' + boundary })).statusCode, 200);
  const prebuilt = { text: 'xin chào', voiceId: 'vi-VN-Standard-A', speed: 1, dialect: 'north' };
  await new FileAudioStore(dir).write(ttsCacheKey(prebuilt), bytes);
  const audio = await inject('/v1/ai-local/speech/synthesize', prebuilt);
  assert.equal(audio.statusCode, 200);
  assert.equal((await inject('/v1/speech/synthesize', { ...prebuilt, text: 'chưa có tệp' })).statusCode, 503);
  const quota = (await a.inject({ url: '/v1/quota', headers })).json();
  assert.deepEqual([quota.turns.used, quota.sttSeconds.used, quota.llmTokens.used, connections], [0, 0, 0, 0]);
});
