import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { runNextImport } from '../dist/jobs/contentJobs.js';
import { createBlobStore } from '../dist/services/blob/index.js';
import { seedFromBundled } from '../dist/services/content/seed.js';
import { documentText, proposeContent, scopeRefs } from '../dist/services/content/import/ai.js';
import { ChainExhaustedError } from '../dist/providers/chain.js';
import { splitText } from '../dist/services/content/import/text.js';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from './admin-helpers.mjs';

const fixture = (name) => readFile(new URL('./fixtures/import/' + name, import.meta.url));

/** AI giả: trả lần lượt các giá trị đã định, ghi lại yêu cầu để kiểm (không gọi mạng). */
function fakeLlm(...answers) {
  const calls = [];
  return {
    name: 'fake',
    calls,
    async generateJson(req) {
      calls.push(req);
      const next = answers.length > 1 ? answers.shift() : answers[0];
      if (next instanceof Error) throw next;
      return { json: next, tokens: 1, provider: 'fake' };
    },
  };
}

async function aiContext(t, env = { CONTENT_AI_IMPORT_ENABLED: 'true' }) {
  const directory = await mkdtemp(join(tmpdir(), 'cutit-import-ai-'));
  // Chỉ dependency admission của các fixture dương; worker vẫn nhận llm riêng
  // (gồm ca cố ý thiếu provider để xác nhận worker báo ai_unavailable).
  const ctx = await makeAdminApp({ BLOB_DIR: directory, ...env }, {
    llm: env.CONTENT_AI_IMPORT_ENABLED === 'true' ? { name: 'fixture-admission', async generateJson() { assert.fail('admission must not call provider'); } } : null,
  });
  t.after(async () => {
    await ctx.close();
    await rm(directory, { recursive: true, force: true });
  });
  const db = await ctx.db();
  await seedFromBundled(db);
  await registerUser(ctx, 'nhap.ai');
  await grant(ctx, 'nhap.ai', 'editor');
  const headers = bearer((await enrollFully(ctx, 'nhap.ai')).accessToken);
  const call = (method, path, payload) => ctx.app.inject({ method, url: '/admin/v1/content' + path, payload, headers });
  async function send(bytes, filename) {
    const boundary = 'test-import-ai-boundary';
    return ctx.app.inject({
      method: 'POST', url: '/admin/v1/content/import',
      headers: { ...headers, 'content-type': 'multipart/form-data; boundary=' + boundary },
      payload: Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`),
        bytes, Buffer.from(`\r\n--${boundary}--\r\n`)
      ]),
    });
  }
  const blob = createBlobStore({ BLOB_DIR: directory, BLOB_PROVIDER: 'fs' });
  const worker = (llm) => runNextImport(db, blob, ctx.clock, undefined, llm);
  async function run(bytes, filename, llm) {
    const queued = await send(bytes, filename);
    assert.equal(queued.statusCode, 202, queued.body);
    const { jobId } = queued.json();
    await worker(llm);
    const job = await call('GET', '/import/' + jobId);
    assert.equal(job.statusCode, 200, job.body);
    assert.equal(await blob.exists(`content/import/${jobId}.${filename.split('.').at(-1)}`), false);
    return { jobId, ...job.json() };
  }
  const count = async () => (await db.select({ id: schema.contentEntries.id }).from(schema.contentEntries)).length;
  return { db, call, send, run, count, worker, advance: ctx.advance };
}

const proposal = {
  words: [
    { ref: 'bo', doc: { vi: 'quả bơ', en: 'avocado' } },
  ],
  sentences: [
    {
      ref: 'an-bo',
      doc: {
        level: 1, topic: 'food', translation: 'I eat an avocado.',
        tokens: [{ text: 'Tôi', tag: 'word' }, { text: 'ăn', tag: 'word' }, { text: 'quả', tag: 'word' }, { text: 'bơ', tag: 'word' }],
        accepted: [[0, 1, 2, 3]],
      },
    },
  ],
  lessons: [{ unitId: 'u1', title: 'Trái cây', exercises: [
    { type: 'meaning', word: 'bo', dir: 'vi-en' }, { type: 'build', sentence: 'an-bo' },
  ] }],
};

test('khóa AI: 6 đoạn mất 8 phút không để Gateway khác gọi AI lần nữa', async (t) => {
  const { run, advance, worker } = await aiContext(t);
  const rival = fakeLlm(proposal);
  let calls = 0;
  const result = await run(Buffer.from('a'.repeat(300_000)), 'dai.txt', {
    name: 'slow',
    async generateJson() {
      calls++;
      advance(80_000);
      await worker(rival);
      return { json: proposal, tokens: 1 };
    },
  });
  assert.equal(rival.calls.length, 0);
  assert.equal(calls, 6);
  assert.equal(result.status, 'ready');
});

test('khóa AI: khi quá hạn, Gateway khác nhận lại và chủ cũ không gọi đoạn tiếp', async (t) => {
  const { run, advance, worker } = await aiContext(t);
  const rival = fakeLlm(proposal);
  let calls = 0;
  const result = await run(Buffer.from('a'.repeat(60_000)), 'tre.txt', {
    name: 'stalled',
    async generateJson() {
      calls++;
      if (calls === 1) {
        advance(7 * 60_000);
        await worker(rival);
      }
      return { json: proposal, tokens: 1 };
    },
  });
  assert.equal(rival.calls.length, 2);
  assert.equal(calls, 1);
  assert.equal(result.status, 'ready');
});

test('khóa AI: đủ 300 giây theo cấu hình tối đa và thời gian lưu', async (t) => {
  const { run, advance, worker } = await aiContext(t, {
    CONTENT_AI_IMPORT_ENABLED: 'true', CONTENT_AI_IMPORT_TIMEOUT_MS: '300000',
  });
  const rival = fakeLlm(proposal);
  const result = await run(Buffer.from('quả bơ'), 'may-cham.txt', {
    name: 'slowest',
    async generateJson() {
      advance(305_000);
      await worker(rival);
      return { json: proposal, tokens: 1 };
    },
  });
  assert.equal(rival.calls.length, 0);
  assert.equal(result.status, 'ready');
});

test('AI đúng JSON: có mục mới trong xem trước, chưa ghi gì trước khi nhận, nhận => nháp import:ai', async (t) => {
  const { run, call, count, db } = await aiContext(t);
  const llm = fakeLlm(proposal);
  const before = await count();
  const job = await run(Buffer.from('Mã unit: u1\n\nquả bơ nghĩa là avocado.\n\nCâu: Tôi ăn quả bơ.'), 'tu-vung.txt', llm);
  assert.equal(job.status, 'ready', JSON.stringify(job));
  assert.deepEqual(job.result.errors, []);
  assert.deepEqual(job.result.added.map(({ kind }) => kind), ['word', 'sentence']);
  const word = job.result.added[0];
  assert.equal(word.doc.vi, 'quả bơ');
  // bài mới gắn vào unit có sẵn, tham chiếu trỏ đúng mã tạm của từ/câu mới
  assert.equal(job.result.changed.length, 1);
  const unit = job.result.changed[0];
  assert.equal(unit.id, 'u1');
  const lesson = unit.after.lessons.at(-1);
  assert.equal(lesson.title, 'Trái cây');
  assert.equal(lesson.titleEn, 'Trái cây');
  assert.deepEqual(lesson.exercises.map((e) => e.word ?? e.sentence), ['new:1', 'new:2']);
  assert.equal(unit.after.lessons.length, unit.before.lessons.length + 1);
  // chữ tài liệu được gửi đi như dữ liệu, kèm lời dặn không làm theo lệnh trong tài liệu
  assert.equal(llm.calls.length, 1);
  assert.match(llm.calls[0].turns[0].parts[0].text, /quả bơ nghĩa là avocado/);
  assert.match(llm.calls[0].system, /DỮ LIỆU/);
  assert.deepEqual(llm.calls[0].outputIssues(proposal), []);
  assert.ok(llm.calls[0].outputIssues({ items: 'x' }).length);
  assert.equal(await count(), before, 'chưa nhận thì kho không đổi');

  const accepted = await call('POST', `/import/${job.jobId}/accept`, { rows: [1, 2, 3] });
  assert.equal(accepted.statusCode, 200, accepted.body);
  const drafts = await db.select().from(schema.contentEntries).where(eq(schema.contentEntries.origin, 'import:ai'));
  assert.equal(drafts.length, 3);
  assert.ok(drafts.every((row) => row.status === 'draft'));
});

test('AI trả chữ thường hoặc JSON sai: thất bại ai_invalid_output, kho không đổi', async (t) => {
  const { run, count } = await aiContext(t);
  const before = await count();
  for (const answer of ['Đây là danh sách từ...', { items: [{ kind: 'word' }] }, { lessons: [] }]) {
    const job = await run(Buffer.from('quả bơ: avocado'), 'ghi-chu.txt', fakeLlm(answer));
    assert.equal(job.status, 'failed');
    assert.equal(job.error, 'ai_invalid_output');
  }
  const bad = Object.assign(new Error('bad'), { code: 'llm_bad_output' });
  assert.equal((await run(Buffer.from('quả bơ'), 'a.txt', fakeLlm(bad))).error, 'ai_invalid_output');
  // chuỗi nhiều nguồn: mọi nguồn trả sai khuôn => vẫn là ai_invalid_output, không phải "AI bận"
  assert.equal((await run(Buffer.from('quả bơ'), 'd.txt', fakeLlm(new ChainExhaustedError(2, undefined, true)))).error, 'ai_invalid_output');
  assert.equal((await run(Buffer.from('quả bơ'), 'e.txt', fakeLlm(new ChainExhaustedError(2)))).error, 'ai_unavailable');
  const busy = Object.assign(new Error('busy'), { code: 'llm_busy' });
  assert.equal((await run(Buffer.from('quả bơ'), 'b.txt', fakeLlm(busy))).error, 'ai_unavailable');
  assert.equal((await run(Buffer.from('quả bơ'), 'c.txt', undefined)).error, 'ai_unavailable');
  assert.equal(await count(), before);
});

const duplicateRefAnswers = [
  {
    answer: { ...proposal, words: [...proposal.words, { ref: 'bo', doc: { vi: 'xoài', en: 'mango' } }] },
    path: ['words', 1, 'ref'],
  },
  {
    answer: { ...proposal, sentences: [...proposal.sentences, { ...proposal.sentences[0], ref: ' an-bo ' }] },
    path: ['sentences', 1, 'ref'],
  },
  {
    answer: { ...proposal, sentences: [{ ...proposal.sentences[0], ref: ' bo ' }] },
    path: ['sentences', 0, 'ref'],
  },
];

test('AI ref trùng trong cùng phần: từ chối trước khi nối tham chiếu, kể cả khác loại và khoảng trắng', async () => {
  for (const { answer, path } of duplicateRefAnswers) {
    const llm = fakeLlm(answer);
    await assert.rejects(proposeContent(llm, 'Mã unit: u1'), { code: 'ai_invalid_output' });
    assert.deepEqual(llm.calls[0].outputIssues(answer), [{ path, code: 'custom' }]);
  }
});

test('AI ref trùng: job thất bại ai_invalid_output, không có bản xem trước hay thay đổi kho', async (t) => {
  const { run, count } = await aiContext(t);
  const before = await count();
  for (const { answer } of duplicateRefAnswers) {
    const job = await run(Buffer.from('Mã unit: u1, tài liệu có quả bơ và xoài'), 'ma-trung.txt', fakeLlm(answer));
    assert.equal(job.status, 'failed');
    assert.equal(job.error, 'ai_invalid_output');
    assert.equal(job.result ?? null, null);
    assert.equal(await count(), before);
  }
});

test('AI ref giống nhau ở các phần độc lập vẫn hợp lệ và nối đúng từng phần', async () => {
  const text = 'Mã unit: u1\n\n' + 'nội dung học '.repeat(5000);
  const chunks = splitText(text);
  assert.ok(chunks.length > 1);
  const llm = fakeLlm(proposal);
  const result = await proposeContent(llm, text);
  assert.equal(llm.calls.length, chunks.length);
  assert.deepEqual(result.items.map(({ ref }) => ref), chunks.flatMap((_, i) => [
    'p' + (i + 1) + ':bo', 'p' + (i + 1) + ':an-bo',
  ]));
  assert.deepEqual(result.lessons.map(({ exercises }) => exercises.map((e) => e.word ?? e.sentence)),
    chunks.map((_, i) => ['p' + (i + 1) + ':bo', 'p' + (i + 1) + ':an-bo']));
  assert.ok(llm.calls.every((call) => call.outputIssues(proposal).length === 0));
});

test('AI: trường lạ bị báo lỗi theo dòng; unit không có trong kho bị báo, thiếu unitId sai khuôn', async (t) => {
  const { run } = await aiContext(t);
  const job = await run(Buffer.from('Mã unit: u999\ntài liệu'), 'x.txt', fakeLlm({
    words: [
      { ref: 'xoai', doc: { vi: 'xoài', en: 'mango', script: '<b>x</b>' } },
    ],
    sentences: [],
    lessons: [{ unitId: 'u999', title: 'Không có unit', exercises: [{ type: 'listen', word: 'xoai' }] }],
  }));
  assert.equal(job.status, 'ready');
  assert.deepEqual(job.result.added, []);
  assert.deepEqual(job.result.errors.map(({ row, code }) => [row, code]), [[1, 'field'], [2, 'unknown_id']]);
  const missing = await run(Buffer.from('tài liệu'), 'x.txt', fakeLlm({
    ...proposal, lessons: [{ title: 'Thiếu unit', exercises: [{ type: 'listen', word: 'bo' }] }],
  }));
  assert.equal(missing.error, 'ai_invalid_output');
});

test('nhập AI: tài liệu không ghi mã unit thì bỏ bài học AI tự đặt, giữ mọi mục', async () => {
  const output = {
    words: [{ ref: 'bo', doc: { vi: 'quả bơ', en: 'avocado' } }],
    sentences: [],
    lessons: [{ unitId: 'u1', title: 'Tự đặt', exercises: [{ type: 'listen', word: 'bo' }] }],
  };
  const result = await proposeContent(fakeLlm(output), 'Tài liệu chỉ có quả bơ (avocado).');
  assert.deepEqual(result.lessons, []);
  assert.deepEqual(result.items.map(({ kind, doc }) => [kind, doc.vi]), [['word', 'quả bơ']]);
});

test('nhập AI: mã unit phải là từ riêng, không phân biệt hoa thường; u1 không khớp u10', async () => {
  const output = {
    words: [], sentences: [],
    lessons: [{ unitId: 'u1', title: 'Bài', exercises: [{ type: 'listen', word: 'bo' }] }],
  };
  for (const text of ['Bài u1: Trái cây', 'BÀI U1: TRÁI CÂY']) {
    assert.equal((await proposeContent(fakeLlm(output), text)).lessons.length, 1, text);
  }
  assert.equal((await proposeContent(fakeLlm(output), 'Bài u10: Trái cây')).lessons.length, 0);
  assert.equal((await proposeContent(fakeLlm(output), 'bàiu1')).lessons.length, 0);
  assert.equal((await proposeContent(fakeLlm(output), 'u1bài')).lessons.length, 0);
  assert.equal((await proposeContent(fakeLlm(output), 'Unit 1: Giới thiệu')).lessons.length, 1);
  // chữ "unit" chung chung hoặc số unit khác không đủ để giữ mã AI tự đặt
  assert.equal((await proposeContent(fakeLlm(output), 'This unit is about fruit')).lessons.length, 0);
  assert.equal((await proposeContent(fakeLlm(output), 'Unit 2: Trái cây')).lessons.length, 0);
  assert.equal((await proposeContent(fakeLlm(output), 'Unit 10: Trái cây')).lessons.length, 0);
});

test('nhập AI: mã unit ở phần đầu tài liệu dài, bài học ở phần sau vẫn giữ', async () => {
  const text = 'Mã unit: u1\n\n' + 'nội dung học '.repeat(5000);
  const chunks = splitText(text);
  assert.ok(chunks.length > 1);
  const lesson = { unitId: 'u1', title: 'Bài cuối', exercises: [{ type: 'listen', word: 'bo' }] };
  let calls = 0;
  const result = await proposeContent({
    name: 'fake',
    async generateJson() {
      calls++;
      return { json: { words: [], sentences: [], lessons: calls === chunks.length ? [lesson] : [] }, tokens: 1 };
    },
  }, text);
  assert.equal(calls, chunks.length);
  assert.deepEqual(result.lessons, [lesson]);
});

test('tệp hỏng, tệp rỗng và tài liệu quá dài thất bại trước khi gọi AI', async (t) => {
  const { run } = await aiContext(t);
  const llm = fakeLlm(proposal);
  assert.equal((await run(Buffer.from('không phải docx'), 'hong.docx', llm)).error, 'invalid_docx');
  assert.equal((await run(Buffer.from('không phải pdf'), 'hong.pdf', llm)).error, 'invalid_pdf');
  assert.equal((await run(Buffer.from('  \n\n '), 'rong.txt', llm)).error, 'empty_text');
  assert.equal((await run(Buffer.from([0xff, 0xfe, 0x00]), 'sai-ma.txt', llm)).error, 'invalid_utf8');
  const long = ('đoạn văn dài '.repeat(400) + '\n\n').repeat(70);
  assert.equal((await run(Buffer.from(long), 'dai.txt', llm)).error, 'text_too_long');
  assert.equal(llm.calls.length, 0);
});

test('đọc chữ từ .docx và .pdf; chia văn bản dài theo đoạn', async () => {
  assert.match(await documentText('docx', await fixture('tu-vung.docx')), /quả bơ nghĩa là avocado\.\n\nCâu: Tôi ăn quả bơ\./);
  assert.match(await documentText('pdf', await fixture('xin-chao.pdf')), /Xin chao avocado/);
  const parts = splitText(['a'.repeat(30), 'b'.repeat(30), 'c'.repeat(30)].join('\n\n'), 70);
  assert.deepEqual(parts.map((p) => p.length), [62, 30]);
  assert.ok(splitText('x'.repeat(250), 100).every((p) => p.length <= 100));
});

test('CONTENT_AI_IMPORT_ENABLED=false (mặc định): docx/pdf/txt trả 503 ai_import_disabled, không xếp hàng', async (t) => {
  const { send, db } = await aiContext(t, {});
  for (const name of ['tu-vung.docx', 'xin-chao.pdf', 'ghi-chu.txt']) {
    const res = await send(Buffer.from('x'), name);
    assert.equal(res.statusCode, 503, res.body);
    assert.deepEqual(res.json(), { error: 'ai_import_disabled' });
  }
  assert.equal((await db.select().from(schema.contentJobs)).length, 0);
  assert.equal((await send(Buffer.from('x'), 'tu-vung.rtf')).statusCode, 415);
});

test('phần sau của tài liệu dài: ref được gắn số phần, mã có sẵn trong kho giữ nguyên', () => {
  const proposal = {
    items: [{ kind: 'word', ref: 'w1', doc: { text: 'bơ', image: 'img1' } }, { kind: 'image', ref: 'img1', doc: {} }],
    lessons: [{ unitId: 'u1', title: 'Bài', exercises: [{ type: 'meaning', word: 'w1' }, { type: 'meaning', word: 'cu-tit' }] }],
  };
  assert.deepEqual(scopeRefs(proposal, ''), { items: proposal.items, lessons: proposal.lessons });
  const scoped = scopeRefs(proposal, 'p2:');
  assert.deepEqual(scoped.items.map((i) => i.ref), ['p2:w1', 'p2:img1']);
  assert.equal(scoped.items[0].doc.image, 'p2:img1');
  assert.deepEqual(scoped.lessons[0].exercises.map((e) => e.word), ['p2:w1', 'cu-tit']);
  assert.equal(proposal.items[0].ref, 'w1');
});
