import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { encodeWav } from '@vietlearning/audio-dsp';
import { loadConfig } from '../dist/config.js';
import { GatewayError } from '../dist/pipeline/RequestPipeline.js';
import { LlmProviderError } from '../dist/providers/llm.js';
import { CircuitBreaker, FallbackSttProvider } from '../dist/providers/chain.js';
import { GeminiTranscribeProvider } from '../dist/providers/geminiTranscribe.js';
import { OpenAiCompatSttClient } from '../dist/providers/openaiCompat.js';
import { createAiProviders } from '../dist/providers/registry.js';
import { CHAT_VOCABULARY } from '../dist/services/speech/vocabulary.js';
import { makeApp, guest } from './helpers.mjs';

const clock = () => {
  const c = { t: 1_000_000, now: () => c.t, advance: (ms) => (c.t += ms) };
  return c;
};

const geminiJson = (text = 'Xin chào.', tokens = 99) =>
  JSON.stringify({
    status: 'completed',
    usage: { total_tokens: tokens },
    steps: [{ type: 'model_output', content: [{ type: 'text', text }] }]
  });

function multipart(parts) {
  const boundary = '----vl' + Math.random().toString(16).slice(2);
  const chunks = [];
  for (const p of parts) {
    let head = `--${boundary}\r\nContent-Disposition: form-data; name="${p.name}"`;
    if (p.filename) head += `; filename="${p.filename}"\r\nContent-Type: ${p.type}`;
    chunks.push(Buffer.from(head + '\r\n\r\n'), Buffer.isBuffer(p.data) ? p.data : Buffer.from(String(p.data)), Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(chunks), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

const wavOf = (amp, seconds = 1, sr = 16000) => {
  const pcm = new Float32Array(Math.round(sr * seconds));
  for (let i = 0; i < pcm.length; i++) pcm[i] = amp === 0 ? 0 : amp * Math.sin((2 * Math.PI * 440 * i) / sr);
  return Buffer.from(encodeWav(pcm, sr));
};

// ---------- Gemini Transcribe ----------
test('Gemini Transcribe: thân yêu cầu đúng, khóa ở header (không ở URL), kết quả đúng', async () => {
  let seen;
  const provider = new GeminiTranscribeProvider('gemini-secret-key', 'gemini-transcribe-1', 'vi-VN', 8000, async (url, init) => {
    seen = { url, init, body: JSON.parse(init.body) };
    return new Response(geminiJson('  Xin chào.  ', 99), { status: 200 });
  });
  const bytes = Buffer.from('hello-audio');
  const r = await provider.transcribe({ bytes, mimetype: 'audio/wav', vocabulary: ['Cu Tít', 'phở'] });

  assert.equal(seen.url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers['x-goog-api-key'], 'gemini-secret-key');
  assert.match(seen.init.headers['content-type'], /application\/json/);
  assert.ok(!seen.url.includes('gemini-secret-key'));
  assert.deepEqual(seen.body, {
    model: 'gemini-transcribe-1',
    store: false,
    input: [{ type: 'audio', data: bytes.toString('base64'), mime_type: 'audio/wav' }],
    generation_config: {
      transcription_config: { language_codes: ['vi-VN'], custom_vocabulary: ['Cu Tít', 'phở'] }
    }
  });
  assert.equal(r.text, 'Xin chào.');
  assert.equal(r.confidence, 1);
  assert.equal(r.tokens, 99);
  assert.equal(r.provider, 'gemini-stt:gemini-transcribe-1');
});

test('Gemini Transcribe: bỏ custom_vocabulary khi rỗng/siêu 100 mục, MIME lạ => 415', async () => {
  const bodies = [];
  const provider = new GeminiTranscribeProvider('k', 'gemini-transcribe-1', 'vi-VN', 1000, async (_u, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ status: 'completed', usage: { total_tokens: 1 }, steps: [] }), { status: 200 });
  });
  await provider.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/x-wav', vocabulary: [] });
  await provider.transcribe({
    bytes: Buffer.from('a'),
    mimetype: 'audio/ogg',
    vocabulary: Array.from({ length: 120 }, (_, i) => `w${i}`)
  });

  const tc0 = bodies[0].generation_config.transcription_config;
  assert.ok(!('custom_vocabulary' in tc0));
  assert.equal(bodies[0].input[0].mime_type, 'audio/wav');
  const tc1 = bodies[1].generation_config.transcription_config;
  assert.equal(tc1.custom_vocabulary.length, 100);
  assert.equal(tc1.custom_vocabulary[0], 'w0');
  assert.equal(tc1.custom_vocabulary[99], 'w99');
  assert.equal(bodies[1].input[0].mime_type, 'audio/ogg');

  let called = 0;
  const bad = new GeminiTranscribeProvider('k', 'gemini-transcribe-1', 'vi-VN', 1000, async () => {
    called++;
    return new Response('{}');
  });
  await assert.rejects(
    bad.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/webm' }),
    (e) => e instanceof GatewayError && e.statusCode === 415 && e.code === 'unsupported_audio_type'
  );
  assert.equal(called, 0);
});

test('Gemini Transcribe: không có lời nói => text rỗng hợp lệ; ghép mọi text model_output', async () => {
  const withPayload = (payload) =>
    new GeminiTranscribeProvider('k', 'gemini-transcribe-1', 'vi-VN', 1000, async () =>
      new Response(JSON.stringify(payload), { status: 200 })
    );

  const empty = await withPayload({ status: 'completed', usage: { total_tokens: 5 }, steps: [{ type: 'model_output', content: [] }] }).transcribe({
    bytes: Buffer.from('a'),
    mimetype: 'audio/wav'
  });
  assert.equal(empty.text, '');
  assert.equal(empty.confidence, 1);
  assert.equal(empty.tokens, 5);

  const noSteps = await withPayload({ status: 'completed' }).transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav' });
  assert.equal(noSteps.text, '');
  assert.equal(noSteps.tokens, 0);

  const joined = await withPayload({
    status: 'completed',
    usage: { total_tokens: 10 },
    steps: [
      { type: 'reasoning', content: [{ type: 'text', text: 'bỏ qua' }] },
      { type: 'model_output', content: [{ type: 'text', text: ' Xin ' }, { type: 'text', text: 'chào ' }] },
      { type: 'model_output', content: [{ type: 'text', text: 'bạn.' }] }
    ]
  }).transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav' });
  assert.equal(joined.text, 'Xin chào bạn.');
});

test('Gemini Transcribe: sai khuôn/status khác completed => 502 llm_bad_output rồi nguồn kế trong chuỗi', async () => {
  for (const payload of [
    { status: 'failed' },
    { status: 'completed', steps: 'x' },
    { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: 3 }] }] }
  ]) {
    const p = new GeminiTranscribeProvider('k', 'gemini-transcribe-1', 'vi-VN', 1000, async () =>
      new Response(JSON.stringify(payload), { status: 200 })
    );
    await assert.rejects(
      p.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav' }),
      (e) => e instanceof LlmProviderError && e.statusCode === 502 && e.code === 'llm_bad_output'
    );
  }

  const bad = new GeminiTranscribeProvider('k', 'gemini-transcribe-1', 'vi-VN', 1000, async () => new Response('not json', { status: 200 }));
  const next = { name: 'next', async transcribe() { return { text: 'nguồn kế', confidence: 1, tokens: 0 }; } };
  const c = clock();
  const breaker = new CircuitBreaker({ openMs: 180000, failureThreshold: 3, transientOpenMs: 60000, now: c.now });
  const chain = new FallbackSttProvider(
    [{ id: 'gemini-stt:gemini-transcribe-1', provider: bad }, { id: 'next', provider: next }],
    { breaker, budgetMs: 9000, now: c.now }
  );
  const r = await chain.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav' });
  assert.equal(r.text, 'nguồn kế');
  assert.equal(r.provider, 'next');
});

test('Gemini Transcribe: 429 => llm_busy, ngắt mạch rồi nguồn kế; lần sau không gọi lại nguồn 429', async () => {
  const direct = new GeminiTranscribeProvider('k', 'gemini-transcribe-1', 'vi-VN', 1000, async () =>
    new Response('{"error":"lỗi bí mật của nhà cung cấp"}', { status: 429, headers: { 'retry-after': '30' } })
  );
  await assert.rejects(
    direct.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav' }),
    (e) => e.code === 'llm_busy' && e.statusCode === 503 && !e.message.includes('bí mật')
  );

  const c = clock();
  let calls = 0;
  const limited = new GeminiTranscribeProvider('k', 'gemini-transcribe-1', 'vi-VN', 1000, async () => {
    calls++;
    return new Response('', { status: 429 });
  });
  const next = { name: 'next', async transcribe() { return { text: 'ok', confidence: 1, tokens: 0 }; } };
  const breaker = new CircuitBreaker({ openMs: 180000, failureThreshold: 3, transientOpenMs: 60000, now: c.now });
  const chain = new FallbackSttProvider(
    [{ id: 'gemini-stt:gemini-transcribe-1', provider: limited }, { id: 'next', provider: next }],
    { breaker, budgetMs: 9000, now: c.now }
  );
  assert.equal((await chain.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav' })).provider, 'next');
  assert.equal(calls, 1);
  assert.equal((await chain.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav' })).provider, 'next');
  assert.equal(calls, 1, 'nguồn 429 đang ngắt mạch: không gọi lại');
  assert.equal(c.now(), 1_000_000);
});

test('Gemini Transcribe: timeout/mạng dùng httpError/networkError, timeout = min(audio.timeoutMs, timeoutMs), chuỗi thử nguồn kế', async () => {
  const timeout = new GeminiTranscribeProvider('k', 'gemini-transcribe-1', 'vi-VN', 5000, async () => {
    const e = new Error('chậm');
    e.name = 'TimeoutError';
    throw e;
  });
  await assert.rejects(
    timeout.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav', timeoutMs: 100 }),
    (e) => e.code === 'llm_timeout' && e.statusCode === 504
  );

  const net = new GeminiTranscribeProvider('k', 'gemini-transcribe-1', 'vi-VN', 5000, async () => {
    throw new Error('ECONNREFUSED sk-secret-key');
  });
  await assert.rejects(
    net.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav' }),
    (e) => e.code === 'llm_unavailable' && e.statusCode === 502 && !e.message.includes('sk-secret-key')
  );

  // Kiểm ngân sách thực gửi vào AbortSignal.timeout
  const orig = AbortSignal.timeout;
  const seen = [];
  AbortSignal.timeout = (ms) => {
    seen.push(ms);
    return orig.call(AbortSignal, ms);
  };
  try {
    const p = new GeminiTranscribeProvider('k', 'gemini-transcribe-1', 'vi-VN', 5000, async () =>
      new Response(geminiJson('ok', 1), { status: 200 })
    );
    await p.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav', timeoutMs: 100 });
    await p.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav', timeoutMs: 9000 });
  } finally {
    AbortSignal.timeout = orig;
  }
  assert.deepEqual(seen, [100, 5000]);

  const c = clock();
  const breaker = new CircuitBreaker({ openMs: 180000, failureThreshold: 3, transientOpenMs: 60000, now: c.now });
  const next = { name: 'next', async transcribe() { return { text: 'sau timeout', confidence: 1, tokens: 0 }; } };
  const chain = new FallbackSttProvider(
    [{ id: 'gemini-stt:gemini-transcribe-1', provider: timeout }, { id: 'next', provider: next }],
    { breaker, budgetMs: 9000, now: c.now }
  );
  const r = await chain.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav' });
  assert.equal(r.text, 'sau timeout');
  assert.equal(r.provider, 'next');
});

// ---------- Registry + chuỗi đồng ý 4 ----------
test('Registry: gemini:<model transcribe> dùng GeminiTranscribeProvider; sttConsent4 mặc định null; dùng chung ngắt mạch', async () => {
  const cfg = (env) => loadConfig({ NODE_ENV: 'test', ...env });
  const urls = [];
  const bodies = [];
  const fetchImpl = async (url, init) => {
    urls.push(String(url));
    bodies.push(JSON.parse(init.body));
    return new Response(geminiJson('Xin chào', 2), { status: 200 });
  };

  const r = createAiProviders(
    cfg({
      GEMINI_API_KEY: 'k'.repeat(30),
      STT_CHAIN: 'gemini:gemini-transcribe-1',
      STT_CHAIN_CONSENT4: 'gemini:gemini-transcribe-1'
    }),
    { fetchImpl }
  );
  assert.equal(r.skipped.length, 0);
  assert.equal(r.stt.name, 'chain(gemini-stt:gemini-transcribe-1)');
  assert.equal(r.sttConsent4.name, 'chain(gemini-stt:gemini-transcribe-1)');
  const out = await r.stt.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav', vocabulary: ['Cu Tít'] });
  assert.equal(out.provider, 'gemini-stt:gemini-transcribe-1');
  assert.equal(urls[0], 'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.equal(bodies[0].model, 'gemini-transcribe-1');
  assert.deepEqual(bodies[0].generation_config.transcription_config.language_codes, ['vi-VN']);

  const en = createAiProviders(
    cfg({ GEMINI_API_KEY: 'k'.repeat(30), STT_LANGUAGE: 'en', STT_CHAIN: 'gemini:gemini-transcribe-1' }),
    { fetchImpl }
  );
  await en.stt.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav' });
  assert.deepEqual(bodies[1].generation_config.transcription_config.language_codes, ['en']);
  assert.equal(en.sttConsent4, null);
  assert.equal(createAiProviders(cfg({ GEMINI_API_KEY: 'k'.repeat(30) })).sttConsent4, null);

  // Mục gemini khác giữ nguyên đường LLM cũ
  const oldUrls = [];
  const old = createAiProviders(
    cfg({ GEMINI_API_KEY: 'k'.repeat(30), STT_CHAIN: 'gemini:gemini-3.5-flash-lite' }),
    {
      fetchImpl: async (url) => {
        oldUrls.push(String(url));
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"text":"chào","confidence":0.9}' }] } }], usageMetadata: { totalTokenCount: 3 } }),
          { status: 200 }
        );
      }
    }
  );
  const oldOut = await old.stt.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav' });
  assert.equal(oldOut.text, 'chào');
  assert.match(oldUrls[0], /\/models\/gemini-3\.5-flash-lite:generateContent$/);

  // Dùng chung breaker: 429 ở chuỗi stt mở mạch id gemini-stt:gemini-transcribe-1 => chuỗi consent4 không gọi mạng
  let calls = 0;
  const rl = createAiProviders(
    cfg({
      GEMINI_API_KEY: 'k'.repeat(30),
      STT_CHAIN: 'gemini:gemini-transcribe-1',
      STT_CHAIN_CONSENT4: 'gemini:gemini-transcribe-1'
    }),
    { fetchImpl: async () => { calls++; return new Response('', { status: 429 }); } }
  );
  await assert.rejects(rl.stt.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav' }), (e) => e.code === 'llm_busy');
  await assert.rejects(
    rl.sttConsent4.transcribe({ bytes: Buffer.from('a'), mimetype: 'audio/wav' }),
    (e) => e.code === 'llm_busy' && e.providerCalls === 0
  );
  assert.equal(calls, 1);
});

// ---------- Route: chọn chuỗi theo voiceConsent + từ vựng ----------
test('Route: v4 cần đồng ý giọng nói đã đồng bộ của chính tài khoản; giữ chuỗi cũ cho app trước v4', async () => {
  const wav = wavOf(0.1, 0.2);
  const calls = [];
  const mock = name => ({ name, async transcribe() { calls.push(name); return { text: 'xin chào', confidence: 1, tokens: 0 }; } });
  const app = await makeApp({ AUTH_REQUIRED: 'false' }, { stt: mock('base'), sttConsent4: mock('consent4'), llm: null, vision: null });
  const event = data => ({ ...data, at: new Date().toISOString(), clientEventId: randomUUID() });
  const sync = async (headers, e) => {
    const r = await app.inject({ method: 'POST', url: '/v1/sync', payload: { events: [e] }, headers });
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  };
  const check = async (headers, voiceConsent, expected, status = 200) => {
    const before = calls.length;
    const fields = [{ name: 'audio', filename: 'a.wav', type: 'audio/wav', data: wav }];
    if (voiceConsent !== undefined) fields.push({ name: 'voiceConsent', data: voiceConsent });
    for (const [url, extra] of [['/v1/speech/transcribe', []], ['/v1/speech/assess', [{ name: 'expectedText', data: 'Xin chào' }]]]) {
      const mp = multipart([...fields, ...extra]);
      const r = await app.inject({ method: 'POST', url, payload: mp.payload, headers: { ...headers, ...mp.headers } });
      assert.equal(r.statusCode, status, r.body);
    }
    assert.deepEqual(calls.slice(before), expected ? [expected, expected] : []);
  };
  try {
    const { headers } = await guest(app);
    await check({}, '4', 'base'); // dev không xác thực không được vào chuỗi v4
    await check(headers, undefined, 'base');
    await check(headers, '3', 'base');
    await check(headers, '4', 'base'); // chưa đồng ý hoặc chưa đồng bộ
    await check(headers, '4.5', undefined, 400);
    await check(headers, 'bogus', undefined, 400);
    await sync(headers, event({ type: 'consent.grant', key: 'voice', version: '3' }));
    await check(headers, '4', 'base');
    await sync(headers, event({ type: 'consent.grant', key: 'voice', version: '1000' }));
    await check(headers, '1000', 'base'); // phiên bản chưa biết không tự cấp quyền v4
    const grant = event({ type: 'consent.grant', key: 'voice', version: '4' });
    await sync(headers, grant);
    await check(headers, '4', 'consent4');
    await check(headers, '1000', 'consent4'); // chỉ vì đã có đồng ý v4 chính xác
    await check(headers, '3', 'base');
    await check(headers, undefined, 'base');
    const other = await guest(app);
    await sync(other.headers, event({ type: 'consent.grant', key: 'camera', version: '4' }));
    await check(other.headers, '4', 'base');
    await sync(headers, event({ type: 'consent.revoke', key: 'voice' }));
    await check(headers, '4', 'base');
    assert.deepEqual((await sync(headers, grant)).duplicates, [grant.clientEventId]);
    await check(headers, '4', 'base'); // phát lại sự kiện đã xử lý không hồi sinh đồng ý
  } finally { await app.close(); }
});

test('Route: chưa cấu hình chuỗi v4 thì đồng ý v4 vẫn dùng STT cũ', async () => {
  const baseCalls = [];
  const base = { name: 'base', async transcribe(a) { baseCalls.push(a); return { text: 'cũ', confidence: 1, tokens: 0 }; } };
  const app = await makeApp({}, { stt: base, sttConsent4: null, llm: null, vision: null });
  try {
    const { headers } = await guest(app);
    const granted = await app.inject({ method: 'POST', url: '/v1/sync', headers, payload: { events: [{ type: 'consent.grant', key: 'voice', version: '4', at: new Date().toISOString(), clientEventId: randomUUID() }] } });
    assert.equal(granted.statusCode, 200, granted.body);
    const mp = multipart([
      { name: 'audio', filename: 'a.wav', type: 'audio/wav', data: wavOf(0.1, 0.2) },
      { name: 'voiceConsent', data: '4' }
    ]);
    const res = await app.inject({ method: 'POST', url: '/v1/speech/transcribe', payload: mp.payload, headers: { ...headers, ...mp.headers } });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(baseCalls.length, 1);
  } finally { await app.close(); }
});

test('Route: chỉ có STT v4 thì thiếu đồng ý v4 báo 503, không gọi nguồn hay trừ hạn mức người dùng/trần chung', async () => {
  let calls = 0;
  const consent = { name: 'consent4', async transcribe() { calls++; return { text: 'mới', confidence: 1, tokens: 0 }; } };
  const app = await makeApp(
    { MAX_STT_SECONDS_PER_DAY: '5', GLOBAL_MAX_STT_SECONDS_PER_DAY: '2' },
    { stt: null, sttConsent4: consent, llm: null, vision: null }
  );
  try {
    const { headers } = await guest(app);
    const upload = (endpoint) => {
      const parts = [
        { name: 'audio', filename: 'a.wav', type: 'audio/wav', data: wavOf(0.1, 0.2) },
        { name: 'voiceConsent', data: '4' }
      ];
      if (endpoint === 'assess') parts.push({ name: 'expectedText', data: 'mới' });
      const mp = multipart(parts);
      return app.inject({ method: 'POST', url: '/v1/speech/' + endpoint, payload: mp.payload, headers: { ...headers, ...mp.headers } });
    };
    const used = async () => {
      const q = await app.inject({ method: 'GET', url: '/v1/quota', headers });
      assert.equal(q.statusCode, 200, q.body);
      return q.json().sttSeconds.used;
    };
    const unavailable = async (endpoint) => {
      const r = await upload(endpoint);
      assert.equal(r.statusCode, 503, r.body);
      const body = r.json();
      assert.equal(body.error, 'llm_busy');
      for (const field of ['mock', 'text', 'transcript', 'score', 'words']) assert.ok(!(field in body), field);
      assert.equal(r.headers['x-ai-provider'], undefined);
    };

    await unavailable('transcribe');
    await unavailable('assess');
    assert.equal(calls, 0);
    assert.equal(await used(), 0);
    const granted = await app.inject({ method: 'POST', url: '/v1/sync', headers, payload: { events: [{ type: 'consent.grant', key: 'voice', version: '4', at: new Date().toISOString(), clientEventId: randomUUID() }] } });
    assert.equal(granted.statusCode, 200, granted.body);
    const transcript = await upload('transcribe');
    assert.equal(transcript.statusCode, 200, transcript.body);
    assert.equal(transcript.json().mock, false);
    assert.equal(transcript.json().text, 'mới');
    const assessed = await upload('assess');
    assert.equal(assessed.statusCode, 200, assessed.body);
    assert.equal(assessed.json().mock, false);
    assert.equal(assessed.json().transcript, 'mới');
    assert.equal(calls, 2);
    assert.equal(await used(), 2);

    // Hai lượt không có nguồn không chiếm trần chung: đúng hai lượt có nguồn mới dùng hết trần.
    const over = await upload('transcribe');
    assert.equal(over.statusCode, 429, over.body);
    assert.equal(over.json().scope, 'global');
    assert.equal(calls, 2);
    assert.equal(await used(), 2);
    const revoked = await app.inject({ method: 'POST', url: '/v1/sync', headers, payload: { events: [{ type: 'consent.revoke', key: 'voice', at: new Date().toISOString(), clientEventId: randomUUID() }] } });
    assert.equal(revoked.statusCode, 200, revoked.body);
    await unavailable('transcribe');
    await unavailable('assess');
    assert.equal(calls, 2);
    assert.equal(await used(), 2);
  } finally { await app.close(); }
});

test('Từ vựng: chỉ /speech/transcribe gửi custom_vocabulary; /speech/assess không chứa custom_vocabulary hay câu mẫu', async () => {
  assert.ok(Array.isArray(CHAT_VOCABULARY));
  assert.ok(CHAT_VOCABULARY.length < 100);
  for (const w of ['Cu Tít', 'Bé Cu Tít', 'Bà Năm', 'Hội An', 'phở', 'bánh mì', 'bao nhiêu tiền', 'nói lại']) {
    assert.ok(CHAT_VOCABULARY.includes(w), `thiếu ${w}`);
  }

  const bodies = [];
  const provider = new GeminiTranscribeProvider('k', 'gemini-transcribe-1', 'vi-VN', 5000, async (_u, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(geminiJson('Xin chào.', 3), { status: 200 });
  });
  const app = await makeApp({}, { stt: provider, llm: null, vision: null });
  const { headers } = await guest(app);
  const wav = wavOf(0.1, 0.2);

  const mpT = multipart([{ name: 'audio', filename: 'a.wav', type: 'audio/wav', data: wav }]);
  const rt = await app.inject({ method: 'POST', url: '/v1/speech/transcribe', payload: mpT.payload, headers: { ...headers, ...mpT.headers } });
  assert.equal(rt.statusCode, 200, rt.body);
  const tcT = bodies[0].generation_config.transcription_config;
  assert.deepEqual(tcT.custom_vocabulary, [...CHAT_VOCABULARY]);
  assert.deepEqual(tcT.language_codes, ['vi-VN']);

  const sample = 'CAU MAU BI MAT KHONG DUOC GUI';
  const mpA = multipart([
    { name: 'audio', filename: 'a.wav', type: 'audio/wav', data: wav },
    { name: 'expectedText', data: sample }
  ]);
  const ra = await app.inject({ method: 'POST', url: '/v1/speech/assess', payload: mpA.payload, headers: { ...headers, ...mpA.headers } });
  assert.equal(ra.statusCode, 200, ra.body);
  const bodyA = bodies[1];
  assert.ok(!('custom_vocabulary' in bodyA.generation_config.transcription_config));
  const rawA = JSON.stringify(bodyA);
  assert.ok(!rawA.includes('custom_vocabulary'));
  assert.ok(!rawA.includes(sample));
  assert.ok(!rawA.includes('expectedText'));
  await app.close();
});

// ---------- Bộ lọc Whisper ----------
const whisperClient = (fetchImpl, model = 'whisper-large-v3-turbo') =>
  new OpenAiCompatSttClient(
    { name: 'groq:whisper-large-v3-turbo', baseUrl: 'https://api.example/openai/v1', apiKey: 'k', model, language: 'vi', timeoutMs: 5000 },
    fetchImpl
  );

test('Whisper guard: WAV stereo trái im lặng, phải có tiếng vẫn gửi nhà cung cấp', async () => {
  const right = wavOf(0.6, 1);
  const headerSize = 44;
  const dataSize = (right.length - headerSize) * 2;
  const stereo = Buffer.alloc(headerSize + dataSize);
  right.copy(stereo, 0, 0, headerSize);
  stereo.writeUInt32LE(stereo.length - 8, 4);
  stereo.writeUInt16LE(2, 22);
  stereo.writeUInt32LE(right.readUInt32LE(28) * 2, 28);
  stereo.writeUInt16LE(4, 32);
  stereo.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < dataSize; i += 4) {
    stereo.writeInt16LE(right.readInt16LE(headerSize + i / 2), headerSize + i + 2);
  }

  let calls = 0;
  const phrase = 'cảm ơn các bạn đã theo dõi và hẹn gặp lại';
  const client = whisperClient(async () => {
    calls++;
    return Response.json({ text: phrase });
  });
  const result = await client.transcribe({ bytes: stereo, mimetype: 'audio/wav' });
  assert.equal(calls, 1);
  assert.equal(result.text, phrase);
});

test('Whisper guard: im lặng => text rỗng mà KHÔNG gọi nhà cung cấp', async () => {
  let calls = 0;
  const client = whisperClient(async () => {
    calls++;
    return new Response(JSON.stringify({ text: 'cảm ơn các bạn đã theo dõi và hẹn gặp lại' }), { status: 200 });
  });
  const r = await client.transcribe({ bytes: wavOf(0, 1), mimetype: 'audio/wav' });
  assert.equal(r.text, '');
  assert.equal(r.confidence, 1);
  assert.equal(r.tokens, 0);
  assert.equal(calls, 0);
});

test('Whisper guard: nhiễu nhỏ + câu bịa => rỗng; nói to cùng câu => giữ; "Cảm ơn." => giữ; WAV hỏng/model khác bỏ lọc', async () => {
  const quietWav = wavOf(0.02, 1);
  const loudWav = wavOf(0.6, 1);
  const sentences = [
    'cảm ơn các bạn đã theo dõi và hẹn gặp lại',
    'Các bạn hãy đăng ký kênh để ủng hộ kênh của mình nhé!',
    'Hãy subscribe cho kênh La La School để không bỏ lỡ những video hấp dẫn.',
    'hãy đăng ký kênh, để ủng hộ kênh của mình nhé',
    'cảm ơn các bạn đã theo dõi và hẹn gặp lại'.normalize('NFD')
  ];
  for (const s of sentences) {
    const client = whisperClient(async () => new Response(JSON.stringify({ text: s }), { status: 200 }));
    assert.equal((await client.transcribe({ bytes: quietWav, mimetype: 'audio/wav' })).text, '', s);
  }

  const phrase = sentences[0];
  const loud = whisperClient(async () => new Response(JSON.stringify({ text: phrase }), { status: 200 }));
  assert.equal((await loud.transcribe({ bytes: loudWav, mimetype: 'audio/wav' })).text, phrase);

  const thanks = whisperClient(async () => new Response(JSON.stringify({ text: 'Cảm ơn.' }), { status: 200 }));
  assert.equal((await thanks.transcribe({ bytes: quietWav, mimetype: 'audio/wav' })).text, 'Cảm ơn.');

  const extra = whisperClient(async () => new Response(JSON.stringify({ text: `${phrase} nhé` }), { status: 200 }));
  assert.equal((await extra.transcribe({ bytes: quietWav, mimetype: 'audio/wav' })).text, `${phrase} nhé`);

  let calls = 0;
  const badWav = whisperClient(async () => {
    calls++;
    return new Response(JSON.stringify({ text: phrase }), { status: 200 });
  });
  assert.equal((await badWav.transcribe({ bytes: Buffer.from('RIFFxxxx'), mimetype: 'audio/wav' })).text, phrase);
  assert.equal(calls, 1);

  let calls2 = 0;
  const nonWhisper = whisperClient(async () => {
    calls2++;
    return new Response(JSON.stringify({ text: phrase }), { status: 200 });
  }, 'other-model');
  assert.equal((await nonWhisper.transcribe({ bytes: wavOf(0, 1), mimetype: 'audio/wav' })).text, phrase);
  assert.equal(calls2, 1);
});
