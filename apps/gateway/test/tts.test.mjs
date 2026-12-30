import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readWavInfo, encodeWav, decodeWavPcm } from '@vietlearning/audio-dsp';
import { AudioPackSchema } from '@vietlearning/contracts';
import { GeminiTtsProvider, directorPrompt, ttsVoiceId } from '../dist/providers/tts.js';
import { FileAudioStore } from '../dist/services/tts/audioStore.js';
import { runPrebuild, prebuildAudioKey, matchesVerbatim, autoVerdict, approveReviewed, applyCandidatePicks, candidateMatchScore, selectPrebuildPacks } from '../dist/services/tts/prebuild.js';
import { LocalTtsProvider, OpenAiCompatTtsProvider } from '../dist/providers/tts.js';
import { OpenAiCompatSttProvider, createSttProvider } from '../dist/providers/stt.js';
import { GeminiProvider } from '../dist/providers/llm.js';
import { GatewayError } from '../dist/pipeline/RequestPipeline.js';
import { ttsCacheKey } from '../dist/cache/TTSCacheProxy.js';
import { loadConfig } from '../dist/config.js';
import { createContentTtsProvider, createTtsProvider } from '../dist/providers/tts.js';
import { rimeReading } from '../dist/services/tts/prebuildText.js';
import { makeApp, guest } from './helpers.mjs';

const tmp = () => mkdtemp(join(tmpdir(), 'becutit-tts-'));
const fakeWav = () => new Uint8Array(encodeWav(new Float32Array(1600).fill(0.1), 16000));

test('directorPrompt: chỉ dẫn giọng theo miền tách khỏi TRANSCRIPT; lời đọc đứng riêng ở cuối', () => {
  const p = directorPrompt('Chào chị ạ', 'south');
  assert.match(p, /Southern Vietnamese \(Saigon\)/);
  assert.match(p, /Read ONLY the transcript, word for word/);
  assert.ok(p.endsWith('## TRANSCRIPT\nChào chị ạ'));
  assert.match(directorPrompt('a', 'north'), /Hanoi/);
  assert.match(directorPrompt('a', 'central'), /Hue/);
});

test('TTS chỉ bật khi TTS_PROVIDER=gemini (có khóa thôi chưa đủ)', () => {
  const key = 'k'.repeat(39);
  assert.equal(createTtsProvider(loadConfig({ NODE_ENV: 'test', GEMINI_API_KEY: key })), null);
  const p = createTtsProvider(loadConfig({ NODE_ENV: 'test', GEMINI_API_KEY: key, TTS_PROVIDER: 'gemini' }));
  assert.equal(p.model, 'gemini-3.8-flash-tts');
  assert.equal(p.voice, 'Kore');
  assert.equal(createTtsProvider(loadConfig({ NODE_ENV: 'test', TTS_PROVIDER: 'gemini' })), null, 'thiếu khóa');
});

test('GeminiTtsProvider: PCM L16 => WAV hợp lệ; 429 => tts_quota_exhausted; khóa đi qua header', async () => {
  const pcm = Buffer.alloc(48000); // 1 giây 24 kHz
  pcm.writeInt16LE(500, 0); pcm.writeInt16LE(-500, 2); // fixture PCM có dữ liệu, không phải im lặng
  let seen;
  const fetchOk = async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: pcm.toString('base64') } }] } }] }), { status: 200 });
  };
  const p = new GeminiTtsProvider('SECRET', 'gemini-3.8-flash-tts', 'Kore', 1000, fetchOk);
  const { wav } = await p.synthesize({ text: 'Xin chào', dialect: 'south' });
  const info = readWavInfo(wav);
  assert.equal(info.sampleRate, 24000);
  assert.equal(info.durationSec, 1);
  assert.equal(seen.init.headers['x-goog-api-key'], 'SECRET');
  assert.equal(seen.init.redirect, 'error');
  assert.ok(!seen.url.includes('SECRET'));
  const body = JSON.parse(seen.init.body);
  assert.deepEqual(body.generationConfig.responseModalities, ['AUDIO']);
  assert.equal(body.systemInstruction, undefined, 'model TTS từ chối systemInstruction (400)');

  const p429 = new GeminiTtsProvider('SECRET', 'm', 'Kore', 1000, async () => new Response('{}', { status: 429 }));
  await assert.rejects(p429.synthesize({ text: 'a', dialect: 'north' }), (e) => e instanceof GatewayError && e.code === 'tts_quota_exhausted');
});

test('Gemini 3.8: chỉ đọc nguyên văn, metadata riêng và WAV không bị bọc lần hai', async () => {
  const expected = new Uint8Array(encodeWav(new Float32Array(2400).fill(0.1), 24000));
  for (const [model, dialect, accent] of [
    ['gemini-3.8-flash-tts', 'south', 'Saigon'],
    ['gemini-3.8-flash-lite-tts', 'central', 'Hue'],
    ['gemini-3.8-flash-tts', 'north', 'Hanoi']
  ]) {
    let seen;
    const p = new GeminiTtsProvider('fake-key', model, 'Kore', 1000, async (url, init) => {
      seen = { url, init };
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/wav', data: Buffer.from(expected).toString('base64') } }] } }]
      }));
    });
    const text = '  Chào chị ạ'.normalize('NFD');
    const { wav } = await p.synthesize({ text, dialect });
    const body = JSON.parse(seen.init.body);
    assert.equal(seen.url, 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent');
    assert.equal(seen.init.headers['x-goog-api-key'], 'fake-key');
    assert.equal(seen.init.redirect, 'error');
    assert.deepEqual(body.contents.map(c => [c.role, c.parts[0].text]), [['user', 'Chào chị ạ']]);
    assert.match(body.contents[0].parts[0].speech_metadata.style, new RegExp(accent));
    assert.deepEqual(body.generationConfig.speechConfig.voiceConfig, { voice: 'Kore' });
    assert.deepEqual(body.generationConfig.responseFormat.audio, { mimeType: 'AUDIO_WAV', sampleRate: 24000 });
    assert.equal(p.promptVersion, 'd9-v2');
    assert.deepEqual(wav, expected, 'trả nguyên WAV hợp lệ');
    assert.equal(readWavInfo(wav).sampleRate, 24000);
  }
});

test('Gemini 3.8: WAV/PCM hỏng không được trả vào cache; model cũ giữ định dạng cũ', async () => {
  const valid = Buffer.from(encodeWav(new Float32Array(2400).fill(0.1), 24000));
  const truncated = Buffer.from(valid.subarray(0, valid.length - 2));
  truncated.writeUInt32LE(truncated.length - 8, 4); // RIFF đúng nhưng data khai báo dài hơn dữ liệu thật
  const brokenRate = Buffer.from(valid);
  brokenRate.writeUInt32LE(24000, 28); // byteRate sai dù sampleRate đúng
  for (const [mimeType, data] of [
    ['audio/wav', Buffer.alloc(2)],
    ['audio/wav', Buffer.from(fakeWav())], // 16 kHz không đúng kỳ vọng 3.8
    ['audio/wav', truncated],
    ['audio/wav', brokenRate],
    ['audio/l16;rate=24000', Buffer.alloc(1)],
    ['audio/l16;rate=24000;channels=2', Buffer.alloc(4)],
    ['audio/l16;rate=0', Buffer.alloc(4)]
  ]) {
    const p = new GeminiTtsProvider('fake-key', 'gemini-3.8-flash-tts', 'Kore', 1000, async () =>
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType, data: data.toString('base64') } }] } }] })));
    await assert.rejects(p.synthesize({ text: 'Xin chào', dialect: 'north' }), (e) => e instanceof GatewayError && e.code === 'tts_bad_output');
  }
  let legacyBody;
  const legacy = new GeminiTtsProvider('fake-key', 'gemini-2.5-flash-preview-tts', 'Kore', 1000, async (_url, init) => {
    legacyBody = JSON.parse(init.body);
    assert.equal(init.redirect, 'error');
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: Buffer.alloc(4).toString('base64') } }] } }] }));
  });
  await legacy.synthesize({ text: 'Xin chào', dialect: 'north' });
  assert.equal(legacy.promptVersion, 'd9-v1');
  assert.equal(legacyBody.contents[0].parts[0].text, directorPrompt('Xin chào', 'north'));
  assert.equal(legacyBody.contents[0].parts[0].speech_metadata, undefined);
  assert.deepEqual(legacyBody.generationConfig.speechConfig.voiceConfig, { prebuiltVoiceConfig: { voiceName: 'Kore' } });
});

test('Gemini 3.8: reject silent/tiny audio and malformed response with a typed, redacted failure', async () => {
  const silent = Buffer.from(encodeWav(new Float32Array(2400), 24000));
  const tiny = Buffer.from(encodeWav(Float32Array.of(0.1), 24000));
  const payload = (mimeType, data) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType, data } }] } }] }));
  const marker = 'synthetic-upstream-private-marker';
  const failures = [
    () => payload('audio/wav', silent.toString('base64')),
    () => payload('audio/wav', tiny.toString('base64')),
    () => payload('audio/l16;rate=24000', Buffer.alloc(4800).toString('base64')),
    () => payload('audio/l16;rate=24000', Buffer.from([1, 0]).toString('base64')),
    () => new Response(`not JSON ${marker}`),
    () => new Response('null'),
    () => new Response(JSON.stringify({ candidates: [{ content: { parts: 12 } }] })),
    () => new Response(JSON.stringify({ candidates: [{ content: { parts: [null] } }] })),
    () => payload('audio/wav', 123),
    () => payload({ marker }, silent.toString('base64')),
    () => payload(`application/${marker}`, Buffer.from([1, 0, 2, 0]).toString('base64')),
  ];
  for (const model of ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']) {
    for (const response of failures) {
      let calls = 0;
      const p = new GeminiTtsProvider('fixture-only-key', model, 'Kore', 1000, async () => { calls++; return response(); });
      await assert.rejects(p.synthesize({ text: 'rẽ trái', dialect: 'central' }), (e) =>
        e instanceof GatewayError && e.statusCode === 502 && e.code === 'tts_bad_output' && !e.message.includes(marker));
      assert.equal(calls, 1);
    }
  }
});

test('Gemini 3.8 preserves nonzero low-level valid PCM; legacy accepts previous valid format unchanged', async () => {
  // Do not use a subjective amplitude gate. Two PCM16 frames, one nonzero LSB.
  const raw = Buffer.from([1, 0, 0, 0]);
  const response = bytes => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/l16;rate=24000', data: bytes.toString('base64') } }] } }] }));
  const modern = new GeminiTtsProvider('fixture-only-key', 'gemini-3.8-flash-tts', 'Kore', 1000, async () => response(raw));
  const got = await modern.synthesize({ text: 'a', dialect: 'south' });
  assert.equal(readWavInfo(got.wav).dataBytes, raw.length);
  assert.deepEqual(Buffer.from(got.wav.subarray(44)), raw);
  const legacy = new GeminiTtsProvider('fixture-only-key', 'gemini-2.5-flash-preview-tts', 'Kore', 1000, async () => response(Buffer.alloc(2)));
  const old = await legacy.synthesize({ text: 'a', dialect: 'north' });
  assert.equal(readWavInfo(old.wav).dataBytes, 2);
});

test('matchesVerbatim: bỏ qua dấu câu/hoa thường, KHÔNG bỏ qua từ thêm hoặc đổi', () => {
  assert.equal(matchesVerbatim('Chào chị ạ', 'chào chị ạ.'), true);
  assert.equal(matchesVerbatim('Chào chị ạ', 'Chào chị ạ hôn'), false);
  assert.equal(matchesVerbatim('Chị muốn uống gì', 'Chị mua uống gì'), false);
  assert.equal(matchesVerbatim('Cho tôi hai ly cà phê', 'cho tôi 2 ly cà phê.'), true, 'STT viết số bằng chữ số');
  assert.equal(matchesVerbatim('Cho tôi hai ly cà phê', 'cho tôi 3 ly cà phê'), false);
});

test('autoVerdict: đổi số nguyên ở cả hai phía, vẫn loại số sai, thiếu và thừa từ', () => {
  for (const [words, digits] of [
    ['Hai mươi nghìn một quả, em ạ.', '20.000 1 quả em ạ'],
    ['Hai mươi nghìn một quả, em ạ.', '20 nghìn một quả em ạ'],
    ['Đắt quá! Mười lăm nghìn được không chị?', 'Đắt quá, 15 nghìn được không chị?'],
    ['Dạ, năm mươi nghìn ạ.', 'Dạ 50 nghìn ạ'],
    ['Em mới mười chín tuổi.', 'Em mới 19 tuổi.'],
    ['Bạn hai mươi hai tuổi.', 'Bạn 22 tuổi.'],
  ]) {
    assert.equal(matchesVerbatim(words, digits), true, digits);
    assert.equal(matchesVerbatim(digits, words), true, digits);
  }
  assert.equal(autoVerdict('Bạn 22 tuổi', 'Bạn 21 tuổi').ok, false);
  assert.equal(autoVerdict('22', '21').ok, false);
  assert.equal(autoVerdict('Dạ, năm mươi nghìn ạ.', 'Dạ 50 ạ').ok, false);
  assert.equal(autoVerdict('Dạ, năm mươi nghìn ạ.', 'Dạ 50 nghìn nữa ạ').ok, false);
  assert.equal(autoVerdict('Hai mươi nghìn một quả', '20.001 một quả').ok, false);
  assert.equal(autoVerdict('Hai mươi một quả', '20,1 quả').ok, false);
});

test('autoVerdict: ngàn và nghìn chỉ tương đương trong giọng Nam', () => {
  const text = 'Dạ, năm mươi nghìn ạ.';
  assert.equal(matchesVerbatim(text, 'Dạ 50 ngàn ạ', 'south'), true);
  assert.equal(autoVerdict(text, 'Dạ, 50 ngàn à.', 'south').ok, true);
  for (const dialect of ['north', 'central']) {
    assert.equal(autoVerdict(text, 'Dạ 50 ngàn ạ', dialect).ok, false);
  }
  assert.equal(autoVerdict(text, 'Dạ 15 ngàn ạ', 'south').ok, false);
  assert.equal(autoVerdict(text, 'Dạ 50 ngàn nữa ạ', 'south').ok, false);
  assert.equal(autoVerdict('Hai nghìn một trái', 'Hai ngan một trái', 'south').ok, false);
});

/** TTS/STT giả: STT nghe đúng nguyên văn, trừ các câu trong `misread` */
function fakes({ misread = {}, quotaAfter = Infinity, sttFailAt = Infinity } = {}) {
  const calls = { tts: [], stt: 0 };
  const tts = {
    name: 'fake',
    model: 'fake-tts',
    voice: 'Kore',
    promptVersion: 'v1',
    async synthesize({ text }) {
      if (calls.tts.length >= quotaAfter) throw new GatewayError(429, 'tts_quota_exhausted', 'hết');
      calls.tts.push(text);
      const w = fakeWav();
      w.text = text;
      return { wav: Object.assign(w, {}) };
    }
  };
  let lastText = '';
  const origSynth = tts.synthesize;
  tts.synthesize = async (req) => {
    lastText = req.text;
    return origSynth(req);
  };
  const byKey = new Map();
  const stt = {
    name: 'fake-stt',
    async transcribe() {
      calls.stt++;
      if (calls.stt >= sttFailAt) throw new GatewayError(503, 'llm_busy', 'bận');
      return { text: misread[lastText] ?? lastText, confidence: 1, tokens: 1 };
    }
  };
  return { tts, stt, calls, byKey };
}

test('runPrebuild: tạo + kiểm lại; câu đọc thêm từ bị loại; manifest chỉ có câu đạt; chạy lại bỏ qua câu đạt', async () => {
  const dir = await tmp();
  const store = new FileAudioStore(dir);
  const texts = ['xin chào', 'cảm ơn', 'Chào chị ạ', 'tạm biệt'];
  const f = fakes({ misread: { 'Chào chị ạ': 'Chào chị ạ hôn' } });
  const r1 = await runPrebuild({ pack: 'u1', dialect: 'south', texts, tts: f.tts, stt: f.stt, store, maxTries: 2 });
  assert.equal(r1.ok, 3);
  assert.equal(r1.rejected, 1);
  assert.equal(r1.stoppedBy, null);
  assert.deepEqual(r1.rejectedList, [{ text: 'Chào chị ạ', heard: 'Chào chị ạ hôn' }]);
  const pack = AudioPackSchema.parse(await store.readJson('packs/u1-south.json'));
  assert.deepEqual(Object.keys(pack.items).sort(), ['cảm ơn', 'tạm biệt', 'xin chào']);
  const key = ttsCacheKey({ text: 'xin chào', voiceId: ttsVoiceId(f.tts), speed: 1, dialect: 'south' });
  assert.equal(pack.items['xin chào'], key);
  assert.ok(await store.has(key));

  // Lần 2: câu đạt bỏ qua; câu bị loại được tổng hợp lại một lần (tries 2), vẫn SAI CHỮ => hết lượt => loại hẳn
  const f2 = fakes({ misread: { 'Chào chị ạ': 'chào chú ạ' } });
  const r2 = await runPrebuild({ pack: 'u1', dialect: 'south', texts, tts: f2.tts, stt: f2.stt, store, maxTries: 2 });
  assert.deepEqual(f2.calls.tts, ['Chào chị ạ']);
  assert.equal(r2.rejected, 1);
  assert.equal(r2.review, 0);
  assert.ok(!('Chào chị ạ' in AudioPackSchema.parse(await store.readJson('packs/u1-south.json')).items), 'loại => không vào manifest (client dùng TTS máy)');
  const f3 = fakes();
  await runPrebuild({ pack: 'u1', dialect: 'south', texts, tts: f3.tts, stt: f3.stt, store, maxTries: 2 });
  assert.deepEqual(f3.calls.tts, [], 'đã hết số lần thử => không gọi TTS nữa');
  await rm(dir, { recursive: true, force: true });
});

test('runPrebuild: xét lại bản từng bị loại theo luật số và miền Nam, kể cả khi hết lượt thử', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const f = fakes();
  const text = 'Dạ, năm mươi nghìn ạ.';
  const key = ttsCacheKey({ text, voiceId: ttsVoiceId(f.tts), speed: 1, dialect: 'south' });
  const entry = { text, status: 'rejected', heard: 'Dạ, 50 ngàn à.', tries: 2 };
  await store.write(key, fakeWav());
  await store.writeJson('state/u3-south.json', { [key]: entry });

  const r = await runPrebuild({ pack: 'u3', dialect: 'south', texts: [text], tts: f.tts, stt: f.stt, store });
  assert.equal(r.ok, 1);
  assert.deepEqual(f.calls, { tts: [], stt: 0 });
  assert.equal((await store.readJson('packs/u3-south.json')).items[text], key);
});

test('runPrebuild: cụm tối đa hai chữ chỉ được đệm lặng trong WAV gửi STT', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const f = fakes();
  const texts = ['xin chào', 'xin chào chị'];
  const submitted = [];
  const stt = { async transcribe({ bytes }) { submitted.push(bytes); return { text: texts[submitted.length - 1] }; } };

  const r = await runPrebuild({ pack: 'u1', dialect: 'north', texts, tts: f.tts, stt, store });
  assert.equal(r.ok, 2);
  const manifest = await store.readJson('packs/u1-north.json');
  assert.deepEqual(await store.read(manifest.items[texts[0]]), Buffer.from(fakeWav()));
  const { pcm, sampleRate } = decodeWavPcm(submitted[0]);
  assert.equal(sampleRate, 16000);
  assert.equal(pcm.length, 17600);
  assert.ok(pcm.slice(0, 8000).every((sample) => sample === 0));
  assert.ok(pcm.slice(8000, 9600).every((sample) => sample > 0));
  assert.ok(pcm.slice(9600).every((sample) => sample === 0));
  assert.deepEqual(submitted[1], Buffer.from(fakeWav()));
});

test('runPrebuild: kiểm từng vế, ghép WAV và tiếp tục sau khi chạm giới hạn TTS', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const f = fakes();
  const parts = ['Dạ chị ơi,', 'giá 20.000 một quả!', 'Chị lấy không?'];
  const text = parts.join(' ');
  const opts = { pack: 'u2', dialect: 'south', texts: [text], tts: f.tts, store };
  const oldKey = ttsCacheKey({ text, voiceId: ttsVoiceId(f.tts), speed: 1, dialect: 'south' });
  await store.write(oldKey, fakeWav());
  await store.writeJson('state/u2-south.json', { [oldKey]: { text, status: 'ok', tries: 1 } });
  const submitted = [];
  const stt = { async transcribe({ bytes }) {
    submitted.push(bytes);
    return { text: ['Dạ chị ơi,', 'giá 20 ngàn một quả!', 'Chị lấy không?'][submitted.length - 1] };
  } };

  const limited = await runPrebuild({ ...opts, stt, limit: 2 });
  assert.equal(limited.stoppedBy, 'limit');
  assert.deepEqual(f.calls.tts, parts.slice(0, 2));
  assert.equal((await store.readJson('packs/u2-south.json')).items[text], undefined);
  const done = await runPrebuild({ ...opts, stt, limit: 1 });
  assert.deepEqual(f.calls.tts, parts);
  assert.equal(done.ok, 1);
  assert.equal(done.synthesized, 1);
  assert.deepEqual(submitted, parts.map(() => Buffer.from(fakeWav())));
  const key = (await store.readJson('packs/u2-south.json')).items[text];
  assert.equal(key, ttsCacheKey({ text, voiceId: ttsVoiceId(f.tts) + '/clauses-v1', speed: 1, dialect: 'south' }));
  const { pcm, sampleRate } = decodeWavPcm(await store.read(key));
  assert.equal(sampleRate, 16000);
  assert.equal(pcm.length, 11200);
  for (const start of [0, 4800, 9600]) {
    assert.ok(pcm.slice(start, start + 1600).every((sample) => sample > 0));
  }
  for (const start of [1600, 6400]) {
    assert.ok(pcm.slice(start, start + 3200).every((sample) => sample === 0));
  }
  assert.equal((await store.readJson('state/u2-south.json'))[key].heard, 'Dạ chị ơi, giá 20 ngàn một quả! Chị lấy không?');
  assert.equal((await runPrebuild({ ...opts, stt })).synthesized, 0);
});

const twoParts = ['Cháu chào bà ạ,', 'cháu vừa đi học về.'];
const twoPartText = twoParts.join(' ');
const wrongPart = 'chào vừa đi học về.';

test('autoVerdict: chỉ nhận đúng tám cặp địa phương theo chiều địa phương → phổ thông', () => {
  for (const dialect of ['north', 'central', 'south']) {
    for (const [local, standard] of [
      ['ni', 'này'], ['nì', 'này'], ['mô', 'đâu'], ['chi', 'gì'],
      ['mạ', 'mẹ'], ['răng', 'sao'], ['rứa', 'vậy'], ['tê', 'kia'],
    ]) {
      assert.equal(matchesVerbatim(`Nói ${local}`, `Nói ${standard}`, dialect), true);
      assert.equal(autoVerdict(`Nói ${local}`, `Nói ${standard}`, dialect).why, 'cặp từ địa phương');
      assert.equal(autoVerdict(`Nói ${standard}`, `Nói ${local}`, dialect).ok, false);
    }
  }
  assert.equal(autoVerdict('Cái ni đắt quá', 'Cái nấy đắt quá').ok, false);
  assert.equal(autoVerdict('Cái ní đắt quá', 'Cái này đắt quá').ok, false);
  assert.equal(autoVerdict('Cái ni đắt quá', 'Cái này đắt quà').ok, true);
});

test('autoVerdict: chỉ bỏ qua âm tiết đúng vị trí của tên riêng', () => {
  assert.equal(autoVerdict('Chào Bé Cu Tít nhé', 'chào bé cú tít nhè').ok, true);
  assert.equal(autoVerdict('Chào Bé Cu Tít nhé', 'chào mẹ thu tích nhè').why, 'tên riêng');
  assert.equal(autoVerdict('Chào Bé Cu Tít nhé', 'chào mẹ tích nhé').ok, false);
  assert.equal(autoVerdict('Chào Bé Cu Tít nhé', 'chào mẹ thu tích luôn').ok, false);
  assert.equal(autoVerdict('Chào Bé Cu Tít nhé', 'chào mẹ thu thu tích nhé').ok, false);
  assert.equal(autoVerdict('Chào Bé Cu Tịt nhé', 'chào mẹ thu tích nhé').ok, false);
  assert.equal(autoVerdict('Bé Cu Tít', 'mẹ thu tích').ok, false);
});

test('runPrebuild: Gemini chỉ nghe vế Whisper loại, nhận cùng WAV và lời nhắc chép lời chung', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const f = fakes({ misread: { [twoParts[1]]: wrongPart } });
  const requests = [];
  const gemini = createSttProvider(new GeminiProvider('fake-key', 'fake-model', 1000, async (_url, init) => {
    requests.push(JSON.parse(init.body));
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({
      text: twoParts[1], confidence: 1,
    }) }] } }] });
  }));
  const { createSecondListener } = await import('../dist/services/tts/prebuild.js');
  const r = await runPrebuild({
    pack: 'u1', dialect: 'central', texts: [twoPartText], ...f, store,
    stt2: createSecondListener(gemini, 0),
  });
  assert.equal(r.ok, 1);
  assert.equal(requests.length, 1);
  assert.deepEqual(f.calls.tts, twoParts);
  const parts = requests[0].contents[0].parts;
  assert.deepEqual(Buffer.from(parts[0].inlineData.data, 'base64'), Buffer.from(fakeWav()));
  assert.equal(parts[1].text, 'Chép lời đoạn âm thanh.');
  assert.ok(!JSON.stringify(requests[0]).includes(twoParts[1]));
  const state = await store.readJson('state/u1-central.json');
  const entry = state[prebuildAudioKey(twoPartText, 'central', f.tts)];
  assert.equal(entry.checkedBy, 'gemini');
  assert.match(entry.heard2, /cháu vừa đi học về/);
});

test('runPrebuild: Gemini 429 chỉ cảnh báo một lần và tắt cho các gói còn lại', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const f = fakes({ misread: { 'Cháu chào bác': 'Chậu trao bạc' } });
  const warnings = [];
  let calls = 0;
  const gemini = createSttProvider(new GeminiProvider('fake-key', 'fake-model', 1000, async () => {
    calls++;
    return new Response('fake-key', { status: 429 });
  }));
  const { createSecondListener } = await import('../dist/services/tts/prebuild.js');
  const stt2 = createSecondListener(gemini, 0, (line) => warnings.push(line));
  for (const pack of ['u1', 'u2']) {
    const r = await runPrebuild({
      pack, dialect: 'central', texts: ['Cháu chào bác', 'Chào cả nhà'], ...f, store, stt2,
    });
    assert.equal(r.ok, 1);
    assert.equal(r.rejected, 1);
    assert.equal(r.stoppedBy, null);
  }
  assert.equal(calls, 1);
  assert.equal(warnings.length, 1);
  assert.ok(!warnings[0].includes('fake-key'));
});

test('runPrebuild: nghe lại WAV câu bị loại đã hết lượt trước khi gọi TTS', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const f = fakes();
  const text = 'Cháu chào bác';
  const key = prebuildAudioKey(text, 'central', f.tts);
  await store.write(key, fakeWav());
  await store.writeJson('state/chung-central.json', {
    [key]: { text, status: 'rejected', heard: 'Chậu trao bạc', tries: 2 },
  });
  const { createSecondListener } = await import('../dist/services/tts/prebuild.js');
  const stt2 = createSecondListener({ async transcribe() { return { text }; } }, 0);
  const r = await runPrebuild({ pack: 'chung', dialect: 'central', texts: [text], ...f, store, stt2 });
  assert.equal(r.ok, 1);
  assert.deepEqual(f.calls.tts, []);
  assert.equal((await store.readJson('state/chung-central.json'))[key].heard2, text);
});

test('runPrebuild: vế đọc sai một lần được tạo lại riêng', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const f = fakes();
  const transcripts = [twoParts[0], wrongPart, twoParts[1]];
  const stt = { async transcribe() { return { text: transcripts.shift() }; } };

  const r = await runPrebuild({ pack: 'u1', dialect: 'central', texts: [twoPartText], tts: f.tts, stt, store });
  assert.equal(r.ok, 1);
  assert.equal(r.verified, 3);
  assert.deepEqual(f.calls.tts, [...twoParts, twoParts[1]]);
  const key = prebuildAudioKey(twoPartText, 'central', f.tts);
  const state = await store.readJson('state/u1-central.json');
  assert.deepEqual(state[key], {
    text: twoPartText, status: 'ok', heard: twoPartText, tries: 1, byPart: true,
    checkedBy: 'whisper', rule: 'khớp nguyên văn',
  });
});

test('runPrebuild: lần chạy sau dùng lại vế đạt khi câu bị loại', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const f = fakes({ misread: { [twoParts[1]]: wrongPart } });
  const opts = { pack: 'u1', dialect: 'central', texts: [twoPartText], tts: f.tts, stt: f.stt, store, maxTries: 2 };
  const key = prebuildAudioKey(twoPartText, opts.dialect, f.tts);

  const r1 = await runPrebuild(opts);
  assert.deepEqual(r1.rejectedList, [{ text: twoPartText, heard: wrongPart }]);
  assert.deepEqual(f.calls.tts, [...twoParts, twoParts[1]]);
  const state = await store.readJson('state/u1-central.json');
  const [partKey] = Object.entries(state).find(([, entry]) => entry.text === twoParts[0] && entry.status === 'ok');
  assert.ok(await store.has(partKey));
  assert.equal(await store.has(key), false);
  assert.deepEqual((await store.readJson('packs/u1-central.json')).items, {});

  f.calls.tts.length = 0;
  const r2 = await runPrebuild(opts);
  assert.equal(r2.rejected, 1);
  assert.deepEqual(f.calls.tts, [twoParts[1], twoParts[1]]);
  assert.equal(r2.verified, 2);
  assert.equal((await store.readJson('state/u1-central.json'))[key].tries, 2);
  assert.equal((await runPrebuild(opts)).verified, 0, 'câu đã hết lượt thử theo vế');
});

test('runPrebuild: câu cũ hết lượt được thử theo vế đúng một lượt nữa', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const f = fakes({ misread: { [twoParts[1]]: wrongPart } });
  const opts = { pack: 'u1', dialect: 'central', texts: [twoPartText], tts: f.tts, stt: f.stt, store, maxTries: 2 };
  const key = prebuildAudioKey(twoPartText, opts.dialect, f.tts);
  await store.write(key, fakeWav());
  await store.writeJson('state/u1-central.json', {
    [key]: { text: twoPartText, status: 'rejected', heard: `${twoParts[0]} ${wrongPart}`, tries: 2 },
  });

  const r = await runPrebuild(opts);
  assert.equal(r.rejected, 1);
  assert.deepEqual(f.calls.tts, [...twoParts, twoParts[1]]);
  assert.deepEqual((await store.readJson('state/u1-central.json'))[key],
    { text: twoPartText, status: 'rejected', heard: wrongPart, tries: 3, byPart: true });
  assert.equal((await runPrebuild(opts)).verified, 0);
});

test('runPrebuild: giữ lượt thử và WAV chưa kiểm của vế khi dừng giữa câu', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const f = fakes({ misread: { [twoParts[1]]: wrongPart }, sttFailAt: 3 });
  const opts = { pack: 'u1', dialect: 'central', texts: [twoPartText], tts: f.tts, stt: f.stt, store, maxTries: 2 };

  assert.equal((await runPrebuild({ ...opts, limit: 2 })).stoppedBy, 'limit');
  assert.deepEqual(f.calls.tts, twoParts);
  assert.equal((await runPrebuild(opts)).stoppedBy, 'stt-error');
  assert.deepEqual(f.calls.tts, [...twoParts, twoParts[1]]);

  const stt = { async transcribe() { return { text: wrongPart }; } };
  const r = await runPrebuild({ ...opts, stt, limit: 0 });
  assert.equal(r.stoppedBy, null);
  assert.equal(r.verified, 1);
  assert.deepEqual(r.rejectedList, [{ text: twoPartText, heard: wrongPart }]);
  assert.deepEqual(f.calls.tts, [...twoParts, twoParts[1]]);
});

test('runPrebuild: câu ngắn có dấu phẩy và câu dài chỉ có dấu cuối vẫn tổng hợp nguyên câu', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const f = fakes();
  const texts = ['Chào chị, chị đi đâu đấy?', 'Hôm nay em đi học tiếng Việt ở trường.'];
  const r = await runPrebuild({ pack: 'u1', dialect: 'north', texts, tts: f.tts, stt: f.stt, store });
  assert.equal(r.ok, 2);
  assert.deepEqual(f.calls.tts, texts);
});

test('runPrebuild: hết hạn mức TTS => dừng êm; STT lỗi => để unverified, lần sau chỉ kiểm lại', async () => {
  const dir = await tmp();
  const store = new FileAudioStore(dir);
  const texts = ['một', 'hai', 'ba'];
  const f = fakes({ quotaAfter: 1 });
  const r = await runPrebuild({ pack: 'u2', dialect: 'north', texts, tts: f.tts, stt: f.stt, store });
  assert.equal(r.stoppedBy, 'tts-quota');
  assert.equal(r.ok, 1);
  assert.equal(r.missing, 2);

  const g = fakes({ sttFailAt: 1 });
  const r2 = await runPrebuild({ pack: 'u2', dialect: 'north', texts, tts: g.tts, stt: g.stt, store });
  assert.equal(r2.stoppedBy, 'stt-error');
  assert.equal(r2.unverified, 1);
  assert.deepEqual(g.calls.tts, ['hai']);

  const h = fakes();
  // STT giả đọc lastText: lần kiểm lại "hai" không gọi TTS nên đặt lastText bằng cách tổng hợp trước? => dùng STT trả đúng chữ theo thứ tự
  const order = ['hai', 'ba'];
  h.stt.transcribe = async () => ({ text: order.shift(), confidence: 1, tokens: 1 });
  const r3 = await runPrebuild({ pack: 'u2', dialect: 'north', texts, tts: h.tts, stt: h.stt, store });
  assert.deepEqual(h.calls.tts, ['ba'], '"hai" chỉ kiểm lại, không tổng hợp lại');
  assert.equal(r3.ok, 3);
  assert.equal(r3.stoppedBy, null);
  await rm(dir, { recursive: true, force: true });
});

test('Route /audio: phục vụ wav + manifest công khai, chặn tên lạ; /v1/speech/synthesize dùng tệp có sẵn hoặc provider', async () => {
  const dir = await tmp();
  const store = new FileAudioStore(dir);
  const f = fakes();
  const voiceId = ttsVoiceId(f.tts);
  const key = ttsCacheKey({ text: 'Xin chào', voiceId, speed: 1, dialect: 'south' });
  await store.write(key, fakeWav());
  await store.writeJson('packs/u1-south.json', { version: 1, pack: 'u1', dialect: 'south', model: 'm', voice: 'v', items: { 'Xin chào': key } });

  const app = await makeApp({ TTS_AUDIO_DIR: dir }, { tts: null });
  const wav = await app.inject({ method: 'GET', url: `/audio/${key}.wav` });
  assert.equal(wav.statusCode, 200);
  assert.equal(wav.headers['content-type'], 'audio/wav');
  assert.equal(wav.headers['cross-origin-resource-policy'], 'cross-origin');
  assert.equal((await app.inject({ method: 'GET', url: '/audio/packs/u1-south.json' })).json().items['Xin chào'], key);
  assert.equal((await app.inject({ method: 'GET', url: '/audio/..%2Fsecret.wav' })).statusCode, 404);
  assert.equal((await app.inject({ method: 'GET', url: '/audio/packs/..%2Fstate%2Fu1-south.json' })).statusCode, 404);
  assert.equal((await app.inject({ method: 'GET', url: `/audio/${'0'.repeat(64)}.wav` })).statusCode, 404);
  const { headers } = await guest(app);
  const no = await app.inject({ method: 'POST', url: '/v1/speech/synthesize', headers, payload: { text: 'Câu chưa có', dialect: 'south' } });
  assert.equal(no.statusCode, 503);
  await app.close();

  // Có provider: tệp dựng sẵn được dùng lại (không gọi provider); câu mới thì gọi và trả URL tuyệt đối
  const app2 = await makeApp({ TTS_AUDIO_DIR: dir }, { tts: f.tts });
  const g = await guest(app2);
  const hit = await app2.inject({ method: 'POST', url: '/v1/speech/synthesize', headers: g.headers, payload: { text: 'Xin chào', dialect: 'south' } });
  assert.equal(hit.statusCode, 200, hit.body);
  assert.match(hit.json().audioUrl, new RegExp(`^http://[^/]+/audio/${key}\\.wav$`));
  assert.deepEqual(f.calls.tts, []);
  const miss = await app2.inject({ method: 'POST', url: '/v1/speech/synthesize', headers: g.headers, payload: { text: 'Câu mới', dialect: 'north' } });
  assert.equal(miss.statusCode, 200);
  assert.deepEqual(f.calls.tts, ['Câu mới']);
  await app2.close();
  await rm(dir, { recursive: true, force: true });
});

test('OpenAiCompatTtsProvider: giọng theo miền, gửi /audio/speech, khóa cache khác nhau giữa các miền; không phải WAV => lỗi', async () => {
  const sent = [];
  const fetchOk = async (url, init) => {
    sent.push({ url, body: JSON.parse(init.body) });
    return new Response(fakeWav(), { status: 200, headers: { 'content-type': 'audio/wav' } });
  };
  const voices = { north: 'Trúc Ly', central: 'Ngọc Trân', south: 'Thùy Dung' };
  const p = new OpenAiCompatTtsProvider('http://127.0.0.1:8765/v1/', 'vieneu-v3-turbo', voices, 1000, fetchOk);
  const { wav } = await p.synthesize({ text: 'Chào chị ạ', dialect: 'central' });
  assert.equal(readWavInfo(wav).sampleRate, 16000);
  assert.equal(sent[0].url, 'http://127.0.0.1:8765/v1/audio/speech');
  assert.deepEqual(sent[0].body, { model: 'vieneu-v3-turbo', input: 'Chào chị ạ', voice: 'Ngọc Trân', response_format: 'wav' });
  assert.equal(ttsVoiceId(p, 'south'), 'vieneu-v3-turbo/Thùy Dung/oai-v1');
  assert.notEqual(ttsVoiceId(p, 'north'), ttsVoiceId(p, 'south'));
  const bad = new OpenAiCompatTtsProvider('http://x/v1', 'm', voices, 1000, async () => new Response('not audio', { status: 200 }));
  await assert.rejects(bad.synthesize({ text: 'a', dialect: 'north' }), (e) => e instanceof GatewayError && e.code === 'tts_bad_output');

  const cfg = loadConfig({ NODE_ENV: 'test', TTS_PROVIDER: 'openai-compatible', TTS_VOICE_SOUTH: 'Adam' });
  const fromCfg = createTtsProvider(cfg);
  assert.equal(fromCfg.voiceFor('south'), 'Adam');
  assert.equal(fromCfg.voiceFor('north'), 'Trúc Ly');
});

test('LocalTtsProvider (VieNeu trên máy): giọng theo miền, WAV, không gửi khóa/không cần khóa; lỗi dịch vụ mã rõ', async () => {
  const sent = [];
  const fetchOk = async (url, init) => {
    sent.push({ url, body: JSON.parse(init.body), headers: init.headers });
    return new Response(fakeWav(), { status: 200, headers: { 'content-type': 'audio/wav' } });
  };
  const voices = { north: 'Trúc Ly', central: 'Ngọc Trân', south: 'Thùy Dung' };
  const p = new LocalTtsProvider('http://127.0.0.1:8765/v1/', 'vieneu-v3-turbo', voices, 1000, fetchOk);
  assert.equal(p.name, 'vieneu-local');
  assert.equal(p.promptVersion, 'local-v1');
  assert.equal(p.voiceFor('south'), 'Thùy Dung');
  assert.equal(ttsVoiceId(p, 'south'), 'vieneu-v3-turbo/Thùy Dung/local-v1');
  assert.notEqual(ttsVoiceId(p, 'north'), ttsVoiceId(p, 'south'));

  const { wav } = await p.synthesize({ text: 'Chào chị ạ', dialect: 'central' });
  assert.equal(readWavInfo(wav).sampleRate, 16000);
  assert.equal(sent[0].url, 'http://127.0.0.1:8765/v1/audio/speech');
  assert.deepEqual(sent[0].body, { model: 'vieneu-v3-turbo', input: 'Chào chị ạ', voice: 'Ngọc Trân', response_format: 'wav' });
  assert.ok(!JSON.stringify(sent[0].headers).toLowerCase().includes('authorization'), 'không gửi khóa vì máy chủ trên máy không cần');

  const down = new LocalTtsProvider('http://127.0.0.1:8765/v1', 'm', voices, 1000, async () => { throw new Error('ECONNREFUSED'); });
  await assert.rejects(down.synthesize({ text: 'a', dialect: 'north' }), (e) => e instanceof GatewayError && e.statusCode === 502 && e.code === 'tts_unavailable');
  const busy = new LocalTtsProvider('http://127.0.0.1:8765/v1', 'm', voices, 1000, async () => new Response('{}', { status: 429 }));
  await assert.rejects(busy.synthesize({ text: 'a', dialect: 'north' }), (e) => e instanceof GatewayError && e.code === 'tts_quota_exhausted');
  const bad = new LocalTtsProvider('http://127.0.0.1:8765/v1', 'm', voices, 1000, async () => new Response('MP3 không phải WAV', { status: 200 }));
  await assert.rejects(bad.synthesize({ text: 'a', dialect: 'north' }), (e) => e instanceof GatewayError && e.code === 'tts_bad_output');
});

test('Nút Tạo âm thanh: VieNeu trên máy phải bật rõ bằng local (không cần khóa); không cấu hình thì tắt; TTS người học vẫn tắt', () => {
  const none = loadConfig({ NODE_ENV: 'test' });
  assert.equal(none.CONTENT_TTS_PROVIDER, 'none');
  assert.equal(createContentTtsProvider(none), null, 'không báo có dịch vụ đọc khi chưa ai cấu hình');
  const local = loadConfig({ NODE_ENV: 'test', CONTENT_TTS_PROVIDER: 'local' });
  assert.equal(createContentTtsProvider(local)?.name, 'vieneu-local');
  assert.equal(createTtsProvider(local), null, 'bật cho người soạn không bật cho người học');
  assert.equal(createTtsProvider(none), null, 'TTS người học (/v1/speech/synthesize) vẫn tắt mặc định');

  const learnerLocal = loadConfig({ NODE_ENV: 'test', TTS_PROVIDER: 'local' });
  assert.equal(learnerLocal.TTS_PROVIDER, 'local');
  assert.equal(createTtsProvider(learnerLocal)?.name, 'vieneu-local');

  const withKey = loadConfig({ NODE_ENV: 'test', GEMINI_API_KEY: 'AIza' + 'x'.repeat(35) });
  assert.equal(withKey.CONTENT_TTS_PROVIDER, 'gemini');
  assert.equal(createContentTtsProvider(withKey)?.name.startsWith('gemini'), true);

  const keyButLocal = loadConfig({ NODE_ENV: 'test', GEMINI_API_KEY: 'AIza' + 'x'.repeat(35), CONTENT_TTS_PROVIDER: 'local' });
  assert.equal(createContentTtsProvider(keyButLocal)?.name, 'vieneu-local');

  assert.equal(createContentTtsProvider(loadConfig({ NODE_ENV: 'test', CONTENT_TTS_PROVIDER: 'gemini' })), null, 'gemini tường minh nhưng thiếu khóa => tắt');
  assert.equal(createContentTtsProvider(loadConfig({ NODE_ENV: 'test', CONTENT_TTS_PROVIDER: 'none' })), null, 'none tắt hẳn dù có nguồn khác');
});

test('OpenAiCompatSttProvider: gửi multipart tới /audio/transcriptions, trả text', async () => {
  let seen;
  const stt = new OpenAiCompatSttProvider('http://127.0.0.1:8765/v1', 'vi', 1000, async (url, init) => {
    seen = { url, form: init.body };
    return new Response(JSON.stringify({ text: 'Xin chào' }), { status: 200 });
  });
  const r = await stt.transcribe({ bytes: Buffer.from(fakeWav()), mimetype: 'audio/wav' });
  assert.equal(r.text, 'Xin chào');
  assert.equal(seen.url, 'http://127.0.0.1:8765/v1/audio/transcriptions');
  assert.equal(seen.form.get('language'), 'vi');
  assert.ok(seen.form.get('file') instanceof Blob);
});

test('runPrebuild humanReview (giọng Trung): tệp chờ nghe, không vào manifest; duyệt => vào manifest; câu bị loại khi duyệt => tạo lại', async () => {
  const dir = await tmp();
  const store = new FileAudioStore(dir);
  const texts = ['xin chào', 'cảm ơn'];
  const f = fakes({ misread: { 'cảm ơn': 'cám ơn' } });
  const r1 = await runPrebuild({ pack: 'u1', dialect: 'central', texts, tts: f.tts, stt: f.stt, store, humanReview: true });
  assert.equal(r1.review, 2);
  assert.equal(r1.ok, 0);
  assert.deepEqual(AudioPackSchema.parse(await store.readJson('packs/u1-central.json')).items, {});
  const f2 = fakes();
  await runPrebuild({ pack: 'u1', dialect: 'central', texts, tts: f2.tts, stt: f2.stt, store, humanReview: true });
  assert.deepEqual(f2.calls.tts, [], 'chờ nghe => không tạo lại');

  assert.deepEqual(await approveReviewed(store, 'u1', 'central', ['cảm ơn']), { approved: 1, rejected: 1 });
  const f3 = fakes();
  const r3 = await runPrebuild({ pack: 'u1', dialect: 'central', texts, tts: f3.tts, stt: f3.stt, store, humanReview: true });
  assert.deepEqual(f3.calls.tts, ['cảm ơn'], 'câu bị người nghe loại được tạo lại');
  assert.equal(r3.ok, 1);
  assert.deepEqual(Object.keys(AudioPackSchema.parse(await store.readJson('packs/u1-central.json')).items), ['xin chào']);
  await rm(dir, { recursive: true, force: true });
});

test('autoVerdict: câu lệch THANH do STT => đạt; câu thiếu/đổi CHỮ => tạo lại; từ đơn => tin giọng mẫu', async () => {
  const { autoVerdict, matchesIgnoringTones } = await import('../dist/services/tts/prebuild.js');
  assert.equal(autoVerdict('Chào chị, hôm nay trời nóng quá', 'Chào chị, hôm nay trới nọng quà').ok, true, 'thanh Huế bị STT nghe lệch');
  assert.equal(autoVerdict('Chị muốn uống gì không', 'Chị muộn chứ không').ok, false, 'thiếu/đổi chữ');
  assert.equal(autoVerdict('Cho tôi hai ly cà phê', 'cho tôi 2 ly cà phê').ok, true);
  assert.equal(autoVerdict('tôi', 'Ui!').ok, true, 'từ đơn: STT không đáng tin');
  assert.equal(matchesIgnoringTones('ăn ơi', 'an oi'), false, 'giữ dấu chữ ă/ơ, chỉ bỏ dấu thanh');
  assert.equal(matchesIgnoringTones('mẹ ơi', 'me ơi'), true);
});

test('runPrebuild: tệp "review" cũ (đã tắt humanReview) được kiểm lại theo luật tự động, không tổng hợp lại', async () => {
  const dir = await tmp();
  const store = new FileAudioStore(dir);
  const texts = ['xin chào', 'cảm ơn'];
  const f = fakes({ misread: { 'cảm ơn': 'cám ơn' } });
  await runPrebuild({ pack: 'u1', dialect: 'central', texts, tts: f.tts, stt: f.stt, store, humanReview: true });
  const f2 = fakes();
  const heardQueue = ['xin chào', 'cám ơn'];
  const stt = { name: 'queue-stt', async transcribe() { return { text: heardQueue.shift(), confidence: 1, tokens: 0 }; } };
  const r = await runPrebuild({ pack: 'u1', dialect: 'central', texts, tts: f2.tts, stt, store });
  assert.deepEqual(f2.calls.tts, [], 'không tổng hợp lại');
  assert.equal(r.ok, 2, '"cám ơn" chỉ lệch thanh => đạt');
  assert.equal(r.review, 0);
  await rm(dir, { recursive: true, force: true });
});

const toneWav = (level = 0.1) => new Uint8Array(encodeWav(new Float32Array(8000).fill(level), 16000));
/** TTS giả luôn trả đúng `wav` (từ đơn: STT giả trả chuỗi rỗng, luật từ đơn vẫn tin giọng mẫu) */
const withWav = (f, wav) => { f.tts.synthesize = async ({ text }) => { f.calls.tts.push(text); return { wav }; }; return f; };

test('runPrebuild skipSingleWordStt: từ đơn có tiếng => ok, không gọi STT, có trong manifest', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const f = withWav(fakes(), toneWav());
  const r = await runPrebuild({ pack: 'u1', dialect: 'north', texts: ['mẹ'], tts: f.tts, stt: f.stt, store, skipSingleWordStt: true });
  assert.equal(r.ok, 1);
  assert.equal(r.verified, 0);
  assert.equal(f.calls.stt, 0);
  const pack = AudioPackSchema.parse(await store.readJson('packs/u1-north.json'));
  assert.deepEqual(Object.keys(pack.items), ['mẹ']);
});

test('runPrebuild skipSingleWordStt: câu nhiều tiếng vẫn gọi STT và bị loại khi sai chữ', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const f = fakes({ misread: { 'Chào chị ạ': 'Chào chị ạ hôn' } });
  const r = await runPrebuild({ pack: 'u1', dialect: 'north', texts: ['Chào chị ạ'], tts: f.tts, stt: f.stt, store, skipSingleWordStt: true });
  assert.equal(f.calls.stt, 1);
  assert.equal(r.rejected, 1);
  assert.equal(r.ok, 0);
  assert.deepEqual(AudioPackSchema.parse(await store.readJson('packs/u1-north.json')).items, {});
});

test('runPrebuild skipSingleWordStt: từ đơn với WAV im lặng => rejected, không vào manifest, lần sau tổng hợp lại', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const opts = { pack: 'u1', dialect: 'north', texts: ['mẹ'], store, skipSingleWordStt: true };
  const f = withWav(fakes(), toneWav(0));
  const r1 = await runPrebuild({ ...opts, tts: f.tts, stt: f.stt });
  assert.equal(r1.rejected, 1);
  assert.equal(r1.ok, 0);
  assert.equal(f.calls.stt, 0);
  assert.deepEqual(r1.rejectedList, [{ text: 'mẹ', heard: '' }]);
  assert.deepEqual(AudioPackSchema.parse(await store.readJson('packs/u1-north.json')).items, {});

  const g = withWav(fakes(), toneWav());
  const r2 = await runPrebuild({ ...opts, tts: g.tts, stt: g.stt });
  assert.deepEqual(g.calls.tts, ['mẹ'], 'bị loại => tổng hợp lại');
  assert.equal(g.calls.stt, 0);
  assert.equal(r2.ok, 1);
  assert.deepEqual(Object.keys(AudioPackSchema.parse(await store.readJson('packs/u1-north.json')).items), ['mẹ']);
});

test('rimeReading: vần trần đuôi tắc thêm dấu sắc; vần khác hoặc đã có dấu thanh trả null', () => {
  for (const [input, expected] of [
    ['ât', 'ất'],
    ['op', 'óp'],
    ['ich', 'ích'],
    ['uôc', 'uốc'],
    ['ươc', 'ước'],
    ['oăt', 'oắt'],
    ['uêch', 'uếch'],
    ['yêt', 'yết'],
  ]) {
    assert.equal(rimeReading(input), expected.normalize('NFC'), input);
  }
  for (const input of ['an', 'bút', 'át', 'mẹ', 'at an']) {
    assert.equal(rimeReading(input), null, input);
  }
});

test('runPrebuild: vần trần đuôi tắc đọc có dấu sắc, khóa riêng /rime-v1, text gốc giữ nguyên', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const f = fakes();
  const texts = ['ât', 'mẹ'];
  const r = await runPrebuild({ pack: 'u1', dialect: 'north', texts, tts: f.tts, stt: f.stt, store });
  assert.equal(r.ok, 2);
  assert.deepEqual(f.calls.tts, ['ất', 'mẹ']);
  const pack = await store.readJson('packs/u1-north.json');
  const oldKey = (text) => ttsCacheKey({ text, voiceId: ttsVoiceId(f.tts), speed: 1, dialect: 'north' });
  const rimeKey = ttsCacheKey({ text: 'ât', voiceId: ttsVoiceId(f.tts) + '/rime-v1', speed: 1, dialect: 'north' });
  assert.equal(pack.items['ât'], rimeKey);
  assert.notEqual(pack.items['ât'], oldKey('ât'));
  assert.equal(pack.items['mẹ'], oldKey('mẹ'));
  const state = await store.readJson('state/u1-north.json');
  assert.equal(state[rimeKey].text, 'ât');
});

test('runPrebuild không bật skipSingleWordStt: từ đơn vẫn gọi STT', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const f = withWav(fakes(), toneWav());
  const r = await runPrebuild({ pack: 'u1', dialect: 'north', texts: ['mẹ'], tts: f.tts, stt: f.stt, store });
  assert.equal(f.calls.stt, 1);
  assert.equal(r.verified, 1);
  assert.equal(r.ok, 1);
});

const levelWav = (level) => new Uint8Array(encodeWav(new Float32Array(1600).fill(level), 16000));
const makeCandidate = (pack, text, tts, seq, wav, meta = {}) => {
  const wavSha256 = createHash('sha256').update(wav).digest('hex');
  const key = ttsCacheKey({ text, voiceId: `${ttsVoiceId(tts, 'central')}/cand-v2/${encodeURIComponent(pack)}/${seq}/${wavSha256}`, speed: 1, dialect: 'central' });
  return { key, seq, wavSha256, ...meta };
};

test('candidateMatchScore: bỏ dấu thanh, chọn lời nghe tốt hơn trong hai STT và phạt từ thừa', () => {
  assert.equal(candidateMatchScore('Chào chị ạ nhé', 'chào chỉ món nhé'), 0.75);
  assert.equal(candidateMatchScore('Chào chị ạ nhé', 'xấu hoàn toàn', 'chào chỉ món nhé'), 0.75);
  assert.ok(candidateMatchScore('Chào chị ạ', 'chào chị ạ hôn') > candidateMatchScore('Chào chị ạ', 'mèo chó gà'));
  assert.ok(candidateMatchScore('Chào chị ạ', 'chào chị ạ hôn') < 1);
});

test('OpenAiCompatTtsProvider: chỉ gửi seed khi được truyền', async () => {
  const sent = [];
  const fetchOk = async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response(fakeWav(), { status: 200, headers: { 'content-type': 'audio/wav' } });
  };
  const voices = { north: 'Trúc Ly', central: 'Ngọc Trân', south: 'Thùy Dung' };
  const p = new OpenAiCompatTtsProvider('http://127.0.0.1:8765/v1', 'vieneu-v3-turbo', voices, 1000, fetchOk);
  await p.synthesize({ text: 'Chào chị', dialect: 'central' });
  await p.synthesize({ text: 'Chào chị', dialect: 'central', seed: 7 });
  assert.equal('seed' in sent[0], false);
  assert.equal(sent[1].seed, 7);
});

test('runPrebuild candidates: giữ tối đa 3 ứng viên điểm cao nhất, xóa WAV bị đẩy ra, truyền seed khác nhau', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const text = 'một hai ba bốn năm';
  const heardList = [
    'xấu xí hoàn toàn sai hết', // 0.0
    'một xí hoàn toàn sai hết', // 0.2
    'một hai ba bốn sai',       // 0.8
    'một hai xí sai hết',       // 0.4
    'một hai ba sai hết',       // 0.6
  ];
  const wavs = heardList.map((_, i) => levelWav(0.05 + i * 0.04));
  const seeds = [];
  let synthIdx = 0;
  const tts = {
    name: 'fake',
    model: 'fake-tts',
    voice: 'Ngọc Trân',
    promptVersion: 'v1',
    async synthesize({ seed }) {
      seeds.push(seed);
      return { wav: wavs[synthIdx++] };
    },
  };
  let sttIdx = 0;
  const stt = {
    name: 'whisper',
    async transcribe() {
      return { text: heardList[sttIdx++], confidence: 1, tokens: 1 };
    },
  };

  const r = await runPrebuild({
    pack: 'chung',
    dialect: 'central',
    texts: [text],
    tts,
    stt,
    store,
    maxTries: 5,
    candidates: 5,
  });
  assert.equal(r.rejected, 1);
  assert.equal(r.ok, 0);
  assert.equal(r.synthesized, 5);
  assert.equal(new Set(seeds).size, 5);
  assert.ok(seeds.every((s) => typeof s === 'number'));

  const key = prebuildAudioKey(text, 'central', tts);
  const state = await store.readJson('state/chung-central.json');
  const entry = state[key];
  assert.equal(entry.candidates.length, 3);
  assert.deepEqual(entry.candidates.map((c) => c.score), [0.8, 0.6, 0.4]);
  assert.deepEqual(entry.candidates.map((c) => c.heard), [
    'một hai ba bốn sai',
    'một hai ba sai hết',
    'một hai xí sai hết',
  ]);
  for (const c of entry.candidates) {
    assert.equal(await store.has(c.key), true);
  }
  const candKey = (seq) => makeCandidate('chung', text, tts, seq, wavs[seq - 1]).key;
  // seq 1 (0.0) và seq 2 (0.2) bị đẩy ra / không giữ trên đĩa
  assert.equal(await store.has(candKey(1)), false);
  assert.equal(await store.has(candKey(2)), false);
  assert.deepEqual(await store.read(entry.candidates[0].key), Buffer.from(wavs[2]));
  assert.deepEqual(await store.read(entry.candidates[1].key), Buffer.from(wavs[4]));
  assert.deepEqual(await store.read(entry.candidates[2].key), Buffer.from(wavs[3]));
  assert.deepEqual(await store.readJson('packs/chung-central.json'), {
    version: 1, pack: 'chung', dialect: 'central', model: 'fake-tts', voice: 'Ngọc Trân', items: {},
  });
});

test('runPrebuild candidates: câu cũ đã hết lượt vẫn tổng hợp thêm ứng viên (tối đa maxTries)', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const text = 'chào chị nhé ạ';
  const tts = {
    name: 'fake',
    model: 'fake-tts',
    voice: 'Ngọc Trân',
    promptVersion: 'v1',
    async synthesize() { return { wav: fakeWav() }; },
  };
  const key = prebuildAudioKey(text, 'central', tts);
  await store.writeJson('state/chung-central.json', {
    [key]: { text, status: 'rejected', heard: 'sai hoàn toàn hết', tries: 2 },
  });
  let calls = 0;
  const stt = { name: 'whisper', async transcribe() { calls++; return { text: 'chào chị sai hết' }; } };

  const r = await runPrebuild({
    pack: 'chung', dialect: 'central', texts: [text], tts, stt, store, maxTries: 2, candidates: 4,
  });
  assert.equal(r.synthesized, 2);
  assert.equal(calls, 2);
  const state = await store.readJson('state/chung-central.json');
  assert.equal(state[key].candidates.length, 2);
  assert.equal(state[key].tries, 4);
});

test('applyCandidatePicks: chỉ nhận khóa trong candidates, đặt đúng state & passedBy; null giữ nguyên bị loại', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const pickedText = 'một hai ba bốn';
  const nullText = 'năm sáu bảy tám';
  const bogusText = 'chín mười một hai';
  const texts = [pickedText, nullText, bogusText];
  const chosenWav = levelWav(0.3);
  const otherWav = levelWav(0.1);
  const tts = {
    name: 'fake',
    model: 'fake-tts',
    voice: 'Ngọc Trân',
    promptVersion: 'v1',
    async synthesize() { return { wav: otherWav }; },
  };
  const pickedKey = prebuildAudioKey(pickedText, 'central', tts);
  const nullKey = prebuildAudioKey(nullText, 'central', tts);
  const bogusKey = prebuildAudioKey(bogusText, 'central', tts);
  const goodCandidate = makeCandidate('chung', pickedText, tts, 1, chosenWav, { heard: 'một hai ba sai', heard2: 'một hai ba bon', score: 0.75 });
  const otherCandidate = makeCandidate('chung', nullText, tts, 1, otherWav, { heard: 'năm sáu sai', score: 0.5 });
  const candOk = goodCandidate.key;
  const candOther = otherCandidate.key;
  await store.write(candOk, chosenWav);
  await store.write(candOther, otherWav);
  await store.writeJson('state/chung-central.json', {
    [pickedKey]: {
      text: pickedText,
      status: 'rejected',
      heard: 'lời cũ',
      tries: 3,
      candidates: [goodCandidate],
    },
    [nullKey]: {
      text: nullText,
      status: 'rejected',
      heard: 'sai hết',
      tries: 3,
      candidates: [otherCandidate],
    },
    [bogusKey]: {
      text: bogusText,
      status: 'rejected',
      heard: 'sai hết',
      tries: 3,
      candidates: [],
    },
  });

  const res = await applyCandidatePicks({
    store,
    pack: 'chung',
    dialect: 'central',
    texts,
    tts,
    picks: {
      [pickedText]: candOk,
      [nullText]: null,
      [bogusText]: candOk, // khóa thuộc câu khác => phải bị từ chối
    },
  });
  assert.equal(res.picked, 1);
  assert.equal(res.keptRejected, 1);
  assert.equal(res.skipped, 1);
  assert.equal(res.errors.length, 1);
  assert.deepEqual(res.passedBy, { 'nguoi-nghe · chủ dự án chọn bằng tai': 1 });

  const state = await store.readJson('state/chung-central.json');
  assert.equal(state[pickedKey].status, 'ok');
  assert.equal(state[pickedKey].checkedBy, 'nguoi-nghe');
  assert.equal(state[pickedKey].rule, 'chủ dự án chọn bằng tai');
  assert.equal(state[pickedKey].heard, 'một hai ba sai');
  assert.equal(state[pickedKey].heard2, 'một hai ba bon');
  assert.deepEqual(await store.read(pickedKey), Buffer.from(chosenWav));

  assert.equal(state[nullKey].status, 'rejected');
  assert.equal(state[nullKey].heard, 'sai hết');
  assert.equal(state[bogusKey].status, 'rejected');
  assert.equal(await store.has(bogusKey), false);

  const manifest = AudioPackSchema.parse(await store.readJson('packs/chung-central.json'));
  assert.deepEqual(manifest.items, { [pickedText]: pickedKey });

  // Tệp chọn cũ không ghi đè câu đã được duyệt.
  const replay = await applyCandidatePicks({
    store, pack: 'chung', dialect: 'central', texts, tts, picks: { [pickedText]: candOk },
  });
  assert.equal(replay.picked, 0);
  assert.equal(replay.errors.length, 1);
  assert.deepEqual(await store.read(pickedKey), Buffer.from(chosenWav));

  // Chạy runPrebuild lại với limit 0 vẫn thống kê nguoi-nghe trong passedBy
  const f = fakes();
  const r2 = await runPrebuild({ pack: 'chung', dialect: 'central', texts, tts, stt: f.stt, store, maxTries: 2 });
  assert.equal(r2.ok, 1);
  assert.equal(r2.rejected, 2);
  assert.deepEqual(r2.passedBy, { 'nguoi-nghe · chủ dự án chọn bằng tai': 1 });
});

test('runPrebuild mặc định candidates=0 không giữ ứng viên và không đổi hành vi cũ', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const text = 'Chào chị ạ';
  const f = fakes({ misread: { [text]: 'mèo chó gà' } });
  const r1 = await runPrebuild({ pack: 'u1', dialect: 'central', texts: [text], tts: f.tts, stt: f.stt, store, maxTries: 2 });
  assert.equal(r1.synthesized, 1);
  assert.equal(r1.rejected, 1);
  const key = prebuildAudioKey(text, 'central', f.tts);
  const state1 = await store.readJson('state/u1-central.json');
  assert.equal(state1[key].candidates, undefined);
  assert.equal(state1[key].candidateSeq, undefined);
  assert.equal(state1[key].tries, 1);
  const candKey1 = ttsCacheKey({ text, voiceId: `${ttsVoiceId(f.tts, 'central')}/cand-v1/1`, speed: 1, dialect: 'central' });
  assert.equal(await store.has(candKey1), false);
});

test('runPrebuild candidates: câu nhiều vế bị loại vẫn ghép WAV thành ứng viên', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const f = fakes({ misread: { [twoParts[1]]: wrongPart } });
  const r = await runPrebuild({
    pack: 'chung',
    dialect: 'central',
    texts: [twoPartText],
    tts: f.tts,
    stt: f.stt,
    store,
    maxTries: 2,
    candidates: 2,
  });
  assert.equal(r.rejected, 1);
  const key = prebuildAudioKey(twoPartText, 'central', f.tts);
  const state = await store.readJson('state/chung-central.json');
  assert.ok(state[key].candidates?.length >= 1);
  const cand = state[key].candidates[0];
  assert.equal(await store.has(cand.key), true);
  assert.ok(readWavInfo(await store.read(cand.key)).durationSec > 0.2);
});

test('candidates v2: cùng câu/giọng ở hai gói không ghi đè hoặc xóa nhầm WAV ứng viên', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const text = 'một hai ba bốn';
  const sharedWav = levelWav(0.1);
  const tts = {
    name: 'fake', model: 'fake-tts', voice: 'voice', promptVersion: 'v1',
    async synthesize() { return { wav: sharedWav }; },
  };
  const reject = { name: 'whisper', async transcribe() { return { text: 'mèo chó gà' }; } };
  const opts = { store, dialect: 'central', texts: [text], tts, stt: reject, maxTries: 1, candidates: 1 };
  await runPrebuild({ ...opts, pack: 'u1' });
  await runPrebuild({ ...opts, pack: 'chung' });
  const key = prebuildAudioKey(text, 'central', tts);
  const lesson = (await store.readJson('state/u1-central.json'))[key].candidates[0];
  const common = (await store.readJson('state/chung-central.json'))[key].candidates[0];
  // WAV giống nhau và cùng seq nhưng gói khác phải có khóa khác nhau.
  assert.notEqual(lesson.key, common.key);
  assert.equal(lesson.wavSha256, common.wavSha256);
  assert.equal(lesson.seq, common.seq);
  assert.deepEqual(await store.read(lesson.key), Buffer.from(sharedWav));
  assert.deepEqual(await store.read(common.key), Buffer.from(sharedWav));

  // Sao chép metadata từ gói khác: phải từ chối ngay cả khi WAV còn trên đĩa.
  const commonState = await store.readJson('state/chung-central.json');
  commonState[key].candidates = [lesson];
  await store.writeJson('state/chung-central.json', commonState);
  const wrongPack = await applyCandidatePicks({
    store, pack: 'chung', dialect: 'central', texts: [text], tts, picks: { [text]: lesson.key },
  });
  assert.equal(wrongPack.picked, 0);
  assert.equal(wrongPack.errors.length, 1);
  commonState[key].candidates = [common];
  await store.writeJson('state/chung-central.json', commonState);

  // Đổi WAV sau khi chấm: phải từ chối, không đánh dấu đạt.
  await store.write(common.key, levelWav(0.2));
  const tampered = await applyCandidatePicks({
    store, pack: 'chung', dialect: 'central', texts: [text], tts, picks: { [text]: common.key },
  });
  assert.equal(tampered.picked, 0);
  assert.equal(tampered.errors.length, 1);
  assert.equal((await store.readJson('state/chung-central.json'))[key].status, 'rejected');
  await store.write(common.key, sharedWav);

  // Đạt ở u1 thì chỉ xóa ứng viên v2 của u1; chung vẫn giữ đúng WAV.
  const accept = { name: 'whisper', async transcribe() { return { text }; } };
  const result = await runPrebuild({ ...opts, pack: 'u1', stt: accept, maxTries: 2, candidates: 2 });
  assert.equal(result.ok, 1);
  assert.equal(await store.has(lesson.key), false);
  assert.deepEqual(await store.read(common.key), Buffer.from(sharedWav));
});

test('candidates v1: không áp dụng khóa cũ thiếu bằng chứng; giữ WAV và metadata khi tạo ứng viên v2', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const text = 'một hai ba bốn';
  const wav = levelWav(0.1);
  const tts = {
    name: 'fake', model: 'fake-tts', voice: 'voice', promptVersion: 'v1',
    async synthesize() { return { wav }; },
  };
  const reject = { name: 'whisper', async transcribe() { return { text: 'mèo chó gà' }; } };
  const key = prebuildAudioKey(text, 'central', tts);
  const legacyKey = ttsCacheKey({ text, voiceId: `${ttsVoiceId(tts, 'central')}/cand-v1/1`, speed: 1, dialect: 'central' });
  const legacy = { key: legacyKey, heard: 'một hai ba sai', score: 0.75 };
  await store.write(legacyKey, wav);
  await store.writeJson('state/chung-central.json', {
    [key]: { text, status: 'rejected', heard: 'mèo chó gà', tries: 1, candidateSeq: 1, candidates: [legacy] },
  });
  const stale = await applyCandidatePicks({
    store, pack: 'chung', dialect: 'central', texts: [text], tts, picks: { [text]: legacyKey },
  });
  assert.equal(stale.picked, 0);
  assert.equal(stale.errors.length, 1);
  assert.equal(await store.has(key), false);
  await runPrebuild({ store, pack: 'chung', dialect: 'central', texts: [text], tts, stt: reject, maxTries: 2, candidates: 2 });
  const current = (await store.readJson('state/chung-central.json'))[key];
  assert.ok(current.candidates.some((c) => c.wavSha256 && c.seq === 2));
  assert.deepEqual(current.candidates.find((c) => c.key === legacyKey), legacy);
  assert.deepEqual(await store.read(legacyKey), Buffer.from(wav));
  const accept = { name: 'whisper', async transcribe() { return { text }; } };
  const result = await runPrebuild({ store, pack: 'chung', dialect: 'central', texts: [text], tts, stt: accept, maxTries: 3, candidates: 3 });
  assert.equal(result.ok, 1);
  const after = (await store.readJson('state/chung-central.json'))[key];
  assert.deepEqual(after.candidates.find((c) => c.key === legacyKey), legacy);
  assert.deepEqual(await store.read(legacyKey), Buffer.from(wav));
});

test('CLI chọn gói âm thanh: chỉ chấp nhận all và gói đã biết với tên hợp lệ', () => {
  const known = ['u1', 'tones', 'chung'];
  assert.deepEqual(selectPrebuildPacks('all', known), known);
  assert.deepEqual(selectPrebuildPacks('u1', known), ['u1']);
  assert.throws(() => selectPrebuildPacks('not-a-course-pack', known), /không thuộc/);
  assert.throws(() => selectPrebuildPacks('all', ['']), /không hợp lệ/);
});

test('applyCandidatePicks không ghi tệp khi lựa chọn sai kiểu hoặc tên gói rỗng', async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new FileAudioStore(dir);
  const text = 'một hai ba bốn';
  const tts = fakes().tts;
  const key = prebuildAudioKey(text, 'central', tts);
  const entry = { text, status: 'rejected', tries: 1, heard: 'sai' };
  await store.writeJson('state/chung-central.json', { [key]: entry });
  const opts = { store, pack: 'chung', dialect: 'central', texts: [text], tts };
  const result = await applyCandidatePicks({ ...opts, picks: { [text]: Object.create(null) } });
  assert.equal(result.picked, 0);
  assert.equal(result.errors.length, 1);
  assert.equal(await store.has(key), false);
  assert.equal(await store.readJson('packs/chung-central.json'), null);
  assert.deepEqual((await store.readJson('state/chung-central.json'))[key], entry);
  await assert.rejects(applyCandidatePicks({ ...opts, pack: '', picks: {} }), /không hợp lệ/);
});
