import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DbQuotaStore } from '../dist/pipeline/DbQuotaStore.js';
import { quotaDay } from '../dist/pipeline/QuotaStore.js';
import { GatewayError } from '../dist/pipeline/RequestPipeline.js';
import { FileAudioStore } from '../dist/services/tts/audioStore.js';
import { ttsCacheKey } from '../dist/cache/TTSCacheProxy.js';
import { GeminiTtsProvider, ttsVoiceId } from '../dist/providers/tts.js';
import { makeApp, guest, testDbProvider } from './helpers.mjs';

// A local synthetic valid PCM WAV; never invokes a speech service.
const frames = 480;
const wav = Buffer.alloc(44 + frames * 2);
wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4);
wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28);
wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
wav.write('data', 36); wav.writeUInt32LE(frames * 2, 40);
for (let i = 0; i < frames; i++) wav.writeInt16LE(i % 4 === 0 ? 500 : -500, 44 + i * 2);

const fixture = { name: 'local-test-tts', model: 'local-test', voice: 'fixture', promptVersion: 'v1' };

async function setup(t, { tts = null, prebuilt = false, clock } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'cutit-tts-quota-'));
  const db = testDbProvider();
  let app;
  t.after(async () => {
    try { await app?.close(); } finally {
      await db.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
  const audio = join(root, 'audio');
  if (prebuilt) {
    const key = ttsCacheKey({ text: 'abc', voiceId: 'vi-VN-Standard-A', speed: 1, dialect: 'north' });
    await new FileAudioStore(audio).write(key, wav);
  }
  app = await makeApp({
    NODE_ENV: 'test', AUTH_REQUIRED: 'true', PGLITE_DIR: 'memory://',
    BLOB_DIR: join(root, 'blob'), MEDIA_DIR: join(root, 'media'), TTS_AUDIO_DIR: audio,
    CHAT_ENABLED: 'false', ADMIN_API_ENABLED: 'false', LIVE_CALL_ENABLED: 'false',
    MAIL_PROVIDER: 'none', PUSH_PROVIDER: 'none', TURN_PROVIDER: 'none', TTS_PROVIDER: 'none',
    CONTENT_TTS_PROVIDER: 'none', CONTENT_AI_IMPORT_ENABLED: 'false',
    GUEST_QUOTA_FACTOR: '1', MAX_TTS_CHARS_PER_DAY: '7',
  }, { db, ...(clock ? { clock } : {}), llm: null, vision: null, stt: null, sttConsent4: null, tts });
  const g = await guest(app);
  const quota = new DbQuotaStore(db, clock);
  return {
    send: (text) => app.inject({ method: 'POST', url: '/v1/speech/synthesize', headers: g.headers, payload: { text } }),
    usage: (day) => quota.get(g.body.userId, 'tts', day),
    file: (url) => app.inject({ url: new URL(url).pathname }),
  };
}

test('TTS không có provider và không có tệp: các lần 503 không lấy mất hạn mức', async t => {
  const ctx = await setup(t);
  for (let i = 0; i < 2; i++) {
    const res = await ctx.send('abcde');
    assert.equal(res.statusCode, 503);
    assert.equal(res.json().error, 'tts_provider_not_configured');
    assert.equal(res.json().audioUrl, undefined);
    assert.equal(await ctx.usage(), 0);
  }
});

for (const [status, code] of [[502, 'tts_unavailable'], [429, 'tts_quota_exhausted']]) {
  test(`TTS lỗi nguồn ${status}: hoàn hạn mức và cho thử lại`, async t => {
    let calls = 0;
    const ctx = await setup(t, { tts: { ...fixture, synthesize: async () => {
      calls++;
      throw new GatewayError(status, code, 'Lỗi nguồn kiểm thử cô lập');
    } } });
    for (let i = 0; i < 2; i++) {
      const res = await ctx.send('abcde');
      assert.equal(res.statusCode, status);
      assert.equal(res.json().error, code);
      assert.equal(res.json().audioUrl, undefined);
      assert.equal(await ctx.usage(), 0);
    }
    assert.equal(calls, 2);
  });
}

for (const prebuilt of [true, false]) {
  test(`TTS ${prebuilt ? 'tệp có sẵn' : 'nguồn thật theo hợp đồng kiểm thử'} và cache: vẫn tính đủ ký tự thành công`, async t => {
    let calls = 0;
    const ctx = await setup(t, {
      prebuilt, tts: prebuilt ? null : { ...fixture, synthesize: async () => { calls++; return { wav }; } },
    });
    for (let i = 0; i < 2; i++) {
      const res = await ctx.send('abc');
      assert.equal(res.statusCode, 200);
      assert.equal(res.json().cached, i === 1);
      const audio = await ctx.file(res.json().audioUrl);
      assert.equal(audio.statusCode, 200);
      assert.deepEqual(audio.rawPayload, wav);
      assert.equal(await ctx.usage(), (i + 1) * 3);
    }
    const over = await ctx.send('ab');
    assert.equal(over.statusCode, 429);
    assert.equal(over.json().error, 'quota_exceeded');
    assert.equal(await ctx.usage(), 6);
    assert.equal(calls, prebuilt ? 0 : 1);
  });
}

test('Gemini 3.8 invalid provider bytes/body never produce audio URL, cache file or charged learner quota', async t => {
  const silent = Buffer.from(wav); silent.fill(0, 44);
  const inline = (mimeType, bytes) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType, data: bytes.toString('base64') } }] } }] }));
  const marker = 'synthetic-upstream-private-marker';
  const responses = [
    () => inline('audio/wav', silent),
    () => inline('audio/l16;rate=24000', Buffer.from([1, 0])),
    () => new Response(`not JSON ${marker}`),
    () => inline(`application/${marker}`, Buffer.from([1, 0, 2, 0])),
    () => inline('audio/wav', wav),
  ];
  let calls = 0;
  const actualAdapter = new GeminiTtsProvider('fixture-only-key', 'gemini-3.8-flash-tts', 'Kore', 1000, async () => responses[calls++]());
  const ctx = await setup(t, { tts: actualAdapter });
  const text = 'rẽ';
  const key = ttsCacheKey({ text, voiceId: ttsVoiceId(actualAdapter, 'north'), speed: 1, dialect: 'north' });
  const expectedFile = `http://localhost/audio/${key}.wav`;
  for (let i = 0; i < responses.length - 1; i++) {
    const got = await ctx.send(text);
    assert.equal(got.statusCode, 502);
    assert.equal(got.json().error, 'tts_bad_output');
    assert.equal(got.json().audioUrl, undefined);
    assert.ok(!got.body.includes(marker));
    assert.equal(await ctx.usage(), 0);
    assert.equal((await ctx.file(expectedFile)).statusCode, 404);
    assert.equal(calls, i + 1);
  }
  const first = await ctx.send(text);
  assert.equal(first.statusCode, 200);
  assert.equal(first.json().cached, false);
  assert.deepEqual((await ctx.file(first.json().audioUrl)).rawPayload, wav);
  assert.equal(await ctx.usage(), text.length);
  const cached = await ctx.send(text);
  assert.equal(cached.statusCode, 200);
  assert.equal(cached.json().cached, true);
  assert.equal(cached.json().audioUrl, first.json().audioUrl);
  assert.equal(await ctx.usage(), text.length * 2);
  assert.equal(calls, responses.length);
});

test('TTS đang chạy qua 00:00 VN: lỗi hoàn đúng ngày đã giữ, không hoàn lượt thành công cũ', async t => {
  let now = new Date('2026-12-28T16:59:59.000Z');
  const before = quotaDay(now), after = quotaDay(new Date('2026-12-28T17:00:01.000Z'));
  assert.notEqual(before, after);
  let fail = true;
  const ctx = await setup(t, { clock: () => now, tts: { ...fixture, synthesize: async ({ text }) => {
    if (text === 'abcd' && fail) {
      fail = false;
      now = new Date('2026-12-28T17:00:01.000Z');
      throw new GatewayError(502, 'tts_unavailable', 'Lỗi qua ngày kiểm thử');
    }
    return { wav };
  } } });
  assert.equal((await ctx.send('abc')).statusCode, 200);
  assert.equal(await ctx.usage(before), 3);
  assert.equal((await ctx.send('abcd')).statusCode, 502);
  assert.equal(await ctx.usage(before), 3);
  assert.equal(await ctx.usage(after), 0);
  assert.equal((await ctx.send('abcd')).statusCode, 200);
  assert.equal(await ctx.usage(before), 3);
  assert.equal(await ctx.usage(after), 4);
});
