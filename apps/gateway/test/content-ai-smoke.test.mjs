import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT_IMPORT_PROMPT } from '@vietlearning/prompts';
import { evaluateImportSmoke } from '../scripts/content-ai-smoke-check.mjs';
import { proposeContent } from '../dist/services/content/import/ai.js';
import { GeminiProvider } from '../dist/providers/llm.js';
import { OpenAiCompatLlmProvider, toJsonSchema } from '../dist/providers/openaiCompat.js';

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

test('v2 gửi danh sách tách riêng, yêu cầu đủ trường và giữ giới hạn mã unit', async () => {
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
  assert.equal(request.accept(modelOutput), true);
  assert.equal(request.accept({ words: [{ ref: 'w1', doc: { vi: 'xin chào' } }], sentences: [] }), false);
  assert.equal(request.accept({ words: [], sentences: [{ ref: 's1', doc: { translation: 'Hello' } }] }), false);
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
