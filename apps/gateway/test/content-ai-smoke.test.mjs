import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { CONTENT_IMPORT_PROMPT } from '@vietlearning/prompts';
import { evaluateImportSmoke } from '../scripts/content-ai-smoke-check.mjs';
import { proposeContent } from '../dist/services/content/import/ai.js';
import { GeminiProvider } from '../dist/providers/llm.js';
import { OpenAiCompatLlmProvider, toJsonSchema } from '../dist/providers/openaiCompat.js';
import { loadConfig } from '../dist/config.js';
import { createAiProviders } from '../dist/providers/registry.js';

const words = [['xin chào', 'hello'], ['cảm ơn', 'thank you'], ['tạm biệt', 'goodbye'], ['tên', 'name']]
  .map(([vi, en], i) => ({ kind: 'word', ref: `w${i}`, doc: { vi, en } }));
const sentences = [
  ['Tôi tên là Lan.', 'My name is Lan.'],
  ['Bạn tên là gì?', 'What is your name?'],
  ['Rất vui được gặp bạn.', 'Nice to meet you.'],
].map(([vi, translation], i) => {
  const tokens = vi.split(' ').map((text) => ({ text, tag: 'word' }));
  return { kind: 'sentence', ref: `s${i}`, doc: {
    tokens, accepted: [tokens.map((_, index) => index)], translation, level: 1, topic: 'chao-hoi',
  } };
});

test('hàm đánh giá smoke đánh trượt đúng phản hồi một mục đã qua CI cũ', () => {
  const failures = evaluateImportSmoke({ items: [{ kind: 'word', doc: { vi: 'xin chào' } }] }, 'vocabulary');
  for (const { doc: { vi, en } } of words) assert.ok(failures.some((issue) => issue.includes(vi) && issue.includes(en)));
  assert.ok(failures.some((issue) => issue.includes('Tôi tên là Lan')));
});

test('smoke so khớp NFC, hoa thường, dấu câu và kiểm bài tập theo tham chiếu', () => {
  const items = [...structuredClone(words), ...structuredClone(sentences)];
  items[0].doc = { vi: 'XIN CHÀO!', en: 'Hello.' };
  assert.deepEqual(evaluateImportSmoke({ items }, 'vocabulary'), []);
  items[4].doc.accepted = [[0, 0, 2, 3]];
  assert.ok(evaluateImportSmoke({ items }, 'vocabulary').some((issue) => issue.includes('accepted')));

  const lesson = { unitId: 'u1', title: 'Chào hỏi', exercises: [{ type: 'meaning', word: 'w0', dir: 'vi-en' }] };
  assert.deepEqual(evaluateImportSmoke({ items: words, lessons: [lesson] }, 'lesson'), []);
  assert.ok(evaluateImportSmoke({ items: words, lessons: [{ ...lesson, exercises: [] }] }, 'lesson').length);
  assert.ok(evaluateImportSmoke({ items: words, lessons: [{
    ...lesson, exercises: [{ type: 'build', sentence: 'w0' }, { type: 'listen', word: 'missing' }],
  }] }, 'lesson').some((issue) => issue.includes('broken_ref')));
});

test('gửi danh sách tách riêng, yêu cầu đủ trường theo loại bài tập', async () => {
  const modelOutput = {
    words: words.map(({ kind, ...item }) => item),
    sentences: sentences.map(({ kind, ...item }) => item),
  };
  let request;
  const proposal = await proposeContent({
    name: 'test',
    async generateJson(req) {
      request = req;
      return { json: modelOutput, tokens: 1 };
    },
  }, 'Tài liệu A1');
  assert.equal(request.system, CONTENT_IMPORT_PROMPT);
  const schema = toJsonSchema(request.schema);
  assert.deepEqual(schema.required, ['words', 'sentences']);
  for (const [name, fields] of [['words', ['vi', 'en']], ['sentences', ['level', 'topic', 'tokens', 'accepted', 'translation']]]) {
    const item = schema.properties[name].items;
    assert.ok(item.required.includes('ref'));
    assert.deepEqual(item.properties.doc.required, fields);
    assert.ok(item.properties.doc.description);
  }
  assert.deepEqual(request.outputIssues(modelOutput), []);
  assert.ok(request.outputIssues({ words: [{ ref: 'w1', doc: { vi: 'xin chào' } }], sentences: [] }).length);
  assert.ok(request.outputIssues({ words: [], sentences: [{ ref: 's1', doc: { translation: 'Hello' } }] }).length);
  const exercises = schema.properties.lessons.items.properties.exercises;
  assert.equal(exercises.minItems, 1);
  assert.deepEqual(exercises.items.anyOf.map(({ type, required }) => [type, required]), [
    ['object', ['type', 'word', 'dir']], ['object', ['type', 'word']], ['object', ['type', 'sentence']],
  ]);
  assert.deepEqual(proposal, { items: [...words, ...sentences], lessons: [] });
});

test('Gemini và nguồn tương thích OpenAI từ chối JSON hợp lệ khi chạm giới hạn token', async () => {
  const request = { system: 'test', turns: [], schema: {} };
  const text = '{"words":[],"sentences":[]}';
  for (const finishReason of ['MAX_TOKENS', 'STOP']) {
    const gemini = new GeminiProvider('fake', 'fake', 1000, async () => Response.json({
      candidates: [{ finishReason, content: { parts: [{ text }] } }],
    }));
    if (finishReason === 'STOP') assert.deepEqual((await gemini.generateJson(request)).json, JSON.parse(text));
    else await assert.rejects(gemini.generateJson(request), { code: 'llm_bad_output' });
  }
  const compat = new OpenAiCompatLlmProvider({
    name: 'fake', baseUrl: 'https://example.invalid', apiKey: 'fake', model: 'fake', timeoutMs: 1000,
  }, async () => Response.json({ choices: [{ finish_reason: 'length', message: { content: text } }] }));
  await assert.rejects(compat.generateJson(request), { code: 'llm_bad_output' });
});

function importHarness(responses, { times, modelChain } = {}) {
  const logs = [];
  const bodies = [];
  let calls = 0;
  let now = 0;
  const config = loadConfig({
    NODE_ENV: 'test', GEMINI_API_KEY: 'fake-key'.repeat(4), OPENROUTER_API_KEY: 'fake-key'.repeat(4),
    CONTENT_AI_IMPORT_ENABLED: 'true',
    CONTENT_AI_IMPORT_TIMEOUT_MS: '10000', LLM_CHAIN: modelChain,
  });
  const providers = createAiProviders(config, {
    now: () => now,
    log: { info: () => {}, warn: (metadata) => logs.push(metadata) },
    fetchImpl: async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      now += times?.[calls] ?? 0;
      return responses[Math.min(calls++, responses.length - 1)]();
    },
  });
  return { ...providers, logs, bodies, calls: () => calls };
}

const candidate = (text, finishReason = 'STOP') => () => Response.json({
  candidates: [{ finishReason, content: { parts: [{ text }] } }],
});
const valid = candidate('{"words":[],"sentences":[]}');
const unavailable = () => new Response(null, { status: 503 });
const rateLimited = () => new Response(null, { status: 429 });

test('chỉ nhập AI thử lại 503 và 429 tạm thời, có giãn cách và giới hạn', async () => {
  const h = importHarness([unavailable, rateLimited, valid]);
  const started = performance.now();
  await proposeContent(h.contentImport, 'Tài liệu');
  assert.equal(h.calls(), 3);
  assert.ok(performance.now() - started >= 300);

  const exhausted = importHarness([unavailable]);
  await assert.rejects(proposeContent(exhausted.contentImport, 'Tài liệu'), { code: 'ai_unavailable' });
  assert.equal(exhausted.calls(), 3);

  const chat = importHarness([unavailable, valid]);
  await assert.rejects(chat.llm.generateJson({ system: '', turns: [], schema: {} }), { code: 'llm_busy' });
  assert.equal(chat.calls(), 1);
});

test('nhập AI dừng khi Retry-After vượt ngân sách, hoặc quota ngày đã cạn', async () => {
  const budget = importHarness([unavailable, valid], { times: [9400] });
  await assert.rejects(proposeContent(budget.contentImport, 'Tài liệu'), { code: 'ai_unavailable' });
  assert.equal(budget.calls(), 1);
  const hinted = importHarness([() => new Response(null, { status: 429, headers: { 'Retry-After': '11' } }), valid]);
  await assert.rejects(proposeContent(hinted.contentImport, 'Tài liệu'), { code: 'ai_unavailable' });
  assert.equal(hinted.calls(), 1);

  const quota = importHarness([() => Response.json({ error: {
    message: 'private-upstream-body',
    details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
      violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel' }] }],
  } }, { status: 429 }), valid], { modelChain: 'gemini:first,gemini:second' });
  await assert.rejects(proposeContent(quota.contentImport, 'private-document'), { code: 'ai_unavailable' });
  assert.equal(quota.calls(), 1);
  assert.ok(quota.logs.some(({ code }) => code === 'llm_quota_exhausted'));
  assert.doesNotMatch(JSON.stringify(quota.logs), /private-|fake-key/);
});

test('Gemini vẫn thử lại giới hạn theo phút dù thông báo dùng chữ quota, và dừng khi hạn mức bằng 0', async () => {
  const quotaResponse = (limit) => () => Response.json({ error: {
    message: `You exceeded your current quota. Quota exceeded for metric: generate_requests, limit: ${limit}`,
    details: [{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
      violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel' }] }],
  } }, { status: 429 });
  const perMinute = importHarness([quotaResponse(10), valid]);
  await proposeContent(perMinute.contentImport, 'Tài liệu');
  assert.equal(perMinute.calls(), 2);
  const disabled = importHarness([quotaResponse(0), valid]);
  await assert.rejects(proposeContent(disabled.contentImport, 'Tài liệu'),
    (error) => error.code === 'ai_unavailable' && error.cause?.code === 'llm_quota_exhausted');
  assert.equal(disabled.calls(), 1);
});

test('nhập AI tôn trọng RetryInfo của Gemini khi không có header Retry-After', async () => {
  const h = importHarness([() => Response.json({ error: {
    details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '11s' }],
  } }, { status: 429 }), valid]);
  await assert.rejects(proposeContent(h.contentImport, 'Tài liệu'), { code: 'ai_unavailable' });
  assert.equal(h.calls(), 1);
});

test('nhập AI giữ kiểm tra accept khi đã có outputIssues', async () => {
  const h = importHarness([valid, valid]);
  await assert.rejects(h.contentImport.generateJson({
    system: '', turns: [], schema: {}, outputIssues: () => [], accept: () => false,
  }), { badOutputOnly: true });
  assert.equal(h.calls(), 2);
  assert.deepEqual(h.logs.filter(({ code }) => code === 'llm_bad_output').map(({ reason }) => reason), ['accept', 'accept']);
});

test('log độ dài vỏ phản hồi hỏng mà không ghi dữ liệu của nó', async () => {
  const body = 'private-envelope{';
  const h = importHarness([() => new Response(body), valid]);
  await proposeContent(h.contentImport, 'Tài liệu');
  assert.ok(h.logs.some(({ reason, envelopeChars }) => reason === 'invalid_envelope' && envelopeChars === body.length));
  assert.doesNotMatch(JSON.stringify(h.logs), /private-/);
});

test('nhập AI chỉ yêu cầu lại một lần khi sai định dạng và log metadata của cả hai lần', async () => {
  const bad = '{"words":[],"sentences":[],"lessons":[{"unitId":"u1","title":"private-answer","exercises":[{"type":"meaning","word":"w1"}]}]}';
  const h = importHarness([candidate(bad), candidate('private-partial', 'MAX_TOKENS'), valid],
    { modelChain: 'gemini:first,gemini:second,gemini:third' });
  await assert.rejects(proposeContent(h.contentImport, 'private-document'), { code: 'ai_invalid_output' });
  assert.equal(h.calls(), 2);
  assert.notDeepEqual(h.bodies[0].systemInstruction, h.bodies[1].systemInstruction);
  assert.ok(h.logs.some(({ reason, finishReason, outputChars, issues }) =>
    reason === 'schema' && finishReason === 'STOP' && outputChars === bad.length &&
    issues.some(({ path, code }) => path.join('.') === 'lessons.0.exercises.0.dir' && code === 'invalid_type')));
  assert.ok(h.logs.some(({ reason, finishReason, outputChars }) =>
    reason === 'truncated' && finishReason === 'MAX_TOKENS' && outputChars === 'private-partial'.length));
  assert.doesNotMatch(JSON.stringify(h.logs), /private-|fake-key/);
});

test('JSON hỏng hoặc rỗng được chẩn đoán và có thể hồi phục ở cùng nguồn', async () => {
  for (const [output, reason] of [['private-incomplete{', 'invalid_json'], ['', 'empty_output']]) {
    const h = importHarness([candidate(output, 'private-finish'), valid]);
    await proposeContent(h.contentImport, 'private-document');
    assert.equal(h.calls(), 2);
    assert.ok(h.logs.some((log) => log.reason === reason && log.outputChars === output.length));
    assert.doesNotMatch(JSON.stringify(h.logs), /private-|fake-key/);
  }
});

test('nguồn tương thích không gửi thêm yêu cầu khi lần sửa đầu ra nhận HTTP 400', async () => {
  const completion = (text) => () => Response.json({ choices: [{ message: { content: text } }] });
  const h = importHarness([
    completion('{"words":[]}'),
    () => new Response(null, { status: 400 }),
    completion('{"words":[],"sentences":[]}'),
  ], { modelChain: 'openrouter:test-model' });
  await assert.rejects(proposeContent(h.contentImport, 'Tài liệu'), { code: 'ai_unavailable' });
  assert.equal(h.calls(), 2);
});

test('smoke phân biệt kết quả sai với ca chưa kiểm được', async () => {
  const { importSmokeErrorLabel } = await import('../scripts/content-ai-smoke-check.mjs');
  assert.match(importSmokeErrorLabel({ code: 'ai_invalid_output' }), /KẾT QUẢ SAI/);
  assert.match(importSmokeErrorLabel({ code: 'ai_unavailable', cause: { upstreamStatus: 503 } }), /CHƯA KIỂM ĐƯỢC.*503/);
  assert.match(importSmokeErrorLabel({ code: 'tts_quota_exhausted' }), /CHƯA KIỂM ĐƯỢC/);
});

test('CLI smoke thoát 1 cho 503, quota, WAV im lặng và đầu ra sai, thoát 0 khi mọi ca đạt', () => {
  const modelOutput = {
    words: words.map(({ ref, doc }) => ({ ref, doc })),
    sentences: sentences.map(({ ref, doc }) => ({ ref, doc })),
  };
  const lesson = { unitId: 'u1', title: 'Chào hỏi', exercises: [{ type: 'meaning', word: 'w0', dir: 'vi-en' }] };
  const smokePath = fileURLToPath(new URL('../scripts/content-ai-smoke.mjs', import.meta.url));
  const expected = {
    unavailable: /CHƯA KIỂM ĐƯỢC \(nguồn AI trả HTTP 503\) – Từ vựng/,
    quota: /CHƯA KIỂM ĐƯỢC \(hết quota TTS\) – central/,
    silent: /KẾT QUẢ SAI \(âm thanh TTS không hợp lệ\) – central/,
    invalid: /KẾT QUẢ SAI.*Bài học unit u1/,
    ok: /ok Bài học unit u1/,
  };
  for (const [scenario, label] of Object.entries(expected)) {
    const installFetch = `
      import { registerHooks } from 'node:module';
      registerHooks({ resolve(specifier, context, nextResolve) {
        return specifier === 'dotenv'
          ? { url: 'data:text/javascript,export const config = () => ({})', shortCircuit: true }
          : nextResolve(specifier, context);
      } });
      const scenario = ${JSON.stringify(scenario)};
      globalThis.fetch = async (_url, init) => {
        const body = JSON.parse(init.body);
        const part = body.contents[0].parts[0];
        const prompt = part.text;
        if (body.generationConfig.responseModalities) {
          // Gemini 3.8: lời đọc nguyên văn; chỉ dẫn vùng nằm trong speech_metadata.
          const accent = {
            'Xin chào, tôi tên là Lan.': 'Northern Vietnamese (Hanoi)',
            'Hôm nay trời đẹp quá.': 'Southern Vietnamese (Saigon)',
            'Mời bạn ăn cơm.': 'Central Vietnamese (Hue)',
          }[prompt];
          if (!accent || !part.speech_metadata?.style?.includes(accent)) {
            throw new Error('Gemini 3.8 TTS fixture: sai văn bản hoặc metadata giọng');
          }
          if (scenario === 'quota' && accent === 'Central Vietnamese (Hue)') return new Response(null, { status: 429 });
          // Synthetic PCM fixture, not generated speech: preserve the one-second
          // shape, but only the explicit silence scenario has all-zero samples.
          const pcm = Buffer.alloc(48000);
          if (scenario !== 'silent' || accent !== 'Central Vietnamese (Hue)') {
            pcm.writeInt16LE(500, 0);
            pcm.writeInt16LE(-500, 2);
          }
          const inlineData = { mimeType: 'audio/L16', data: pcm.toString('base64') };
          return Response.json({ candidates: [{ content: { parts: [{ inlineData }] } }] });
        }
        const isLesson = prompt.includes('Mã unit: u1');
        if (scenario === 'unavailable' && !isLesson) return new Response(null, { status: 503 });
        const json = ${JSON.stringify(modelOutput)};
        if (isLesson) json.lessons = [${JSON.stringify(lesson)}];
        if (scenario === 'invalid' && isLesson) delete json.sentences;
        return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(json) }] } }] });
      };`;
    const run = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(installFetch)}`, smokePath], {
      env: { GEMINI_API_KEY: 'fake-key'.repeat(4), CONTENT_AI_IMPORT_ENABLED: 'true', CONTENT_TTS_PROVIDER: 'gemini' },
      encoding: 'utf8',
    });
    assert.equal(run.status, scenario === 'ok' ? 0 : 1, run.stderr || run.stdout);
    assert.match(run.stdout, label);
    assert.match(run.stdout, /^  ok north .*48044 byte,/m);
    assert.match(run.stdout, /^  ok south .*48044 byte,/m);
    if (scenario === 'quota' || scenario === 'silent') assert.doesNotMatch(run.stdout, /^  ok central /m);
    else assert.match(run.stdout, /^  ok central .*48044 byte,/m);
    if (scenario === 'silent') {
      // The exit failure is genuinely the silent TTS response, not an unrelated AI fixture error.
      assert.match(run.stdout, /^  ok Từ vựng và câu mẫu:/m);
      assert.match(run.stdout, /^  ok Bài học unit u1:/m);
    }
  }
});
