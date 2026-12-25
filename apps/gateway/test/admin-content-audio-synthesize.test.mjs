import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { eq } from 'drizzle-orm';
import { BUNDLED, speakableTexts } from '@vietlearning/content';
import { schema } from '../dist/db/client.js';
import { buildAudioMap } from '../dist/services/content/audioPacks.js';
import { seedFromBundled } from '../dist/services/content/seed.js';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from './admin-helpers.mjs';

function wav(seconds) {
  const size = seconds * 48_000;
  const data = Buffer.alloc(44 + size);
  data.write('RIFF', 0);
  data.writeUInt32LE(data.length - 8, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(24_000, 24);
  data.writeUInt32LE(48_000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(size, 40);
  return data;
}

/** TTS giả: không gọi mạng, ghi lại yêu cầu. */
function fakeTts(seconds = 1) {
  const calls = [];
  return {
    name: 'fake-tts', model: 'fake', voice: 'fake', promptVersion: 'test', calls,
    async synthesize(req) {
      calls.push(req);
      return { wav: new Uint8Array(wav(seconds)) };
    },
  };
}

async function context(t, tts) {
  const dir = await mkdtemp(join(tmpdir(), 'content-audio-tts-'));
  const ctx = await makeAdminApp({ BLOB_DIR: dir }, { tts });
  t.after(async () => {
    await ctx.close();
    await rm(dir, { recursive: true, force: true });
  });
  const db = await ctx.db();
  await seedFromBundled(db);
  async function staff(name, role) {
    await registerUser(ctx, name);
    await grant(ctx, name, role);
    return bearer((await enrollFully(ctx, name)).accessToken);
  }
  const editor = await staff('soan.am.thanh', 'editor');
  const support = await staff('ho.tro.am', 'support');
  const reviewer = await staff('duyet.am.thanh', 'reviewer');
  const call = (headers, path, payload) => ctx.app.inject({ method: 'POST', url: '/admin/v1/content' + path, headers, payload });
  return { db, editor, support, reviewer, call, staff };
}

test('Tạo âm thanh: 20 lượt mỗi tài khoản dù dùng chung IP', async (t) => {
  const { editor, call, staff } = await context(t, null);
  const other = await staff('soan.am.thanh.hai', 'editor');
  const synthesize = (headers) => call(headers, '/audio/synthesize', { text: 'Tôi ăn cơm', dialect: 'north' });
  for (let i = 0; i < 20; i++) assert.equal((await synthesize(editor)).statusCode, 503);
  assert.equal((await synthesize(editor)).statusCode, 429);
  assert.equal((await synthesize(other)).statusCode, 503);
  assert.equal((await synthesize({})).statusCode, 401);
});

test('Tạo âm thanh: yêu cầu chưa xác thực chịu trần IP chung của cụm', async (t) => {
  const ctx = await makeAdminApp({ ADMIN_API_RATE_LIMIT_PER_MINUTE: '2' });
  t.after(() => ctx.close());
  const synthesize = () => ctx.app.inject({ method: 'POST', url: '/admin/v1/content/audio/synthesize' });
  assert.equal((await synthesize()).statusCode, 401);
  assert.equal((await synthesize()).statusCode, 401);
  const other = await ctx.app.inject({ method: 'GET', url: '/admin/v1/content/audio' });
  assert.equal(other.statusCode, 429);
  assert.equal((await synthesize()).statusCode, 429);
});

test('Tạo âm thanh: gọi TTS của Gateway, lưu bản chờ duyệt nguồn worker, có nhật ký', async (t) => {
  // (phần dưới giữ nguyên; thêm ca riêng cho nguồn local mặc định ở cuối tệp)
  const tts = fakeTts();
  const { db, editor, support, reviewer, call } = await context(t, tts);
  assert.equal((await call(support, '/audio/synthesize', { text: 'Tôi ăn cơm', dialect: 'south' })).statusCode, 403);
  assert.equal((await call(editor, '/audio/synthesize', { text: '', dialect: 'south' })).statusCode, 400);
  const res = await call(editor, '/audio/synthesize', { text: 'Tôi ăn cơm'.normalize('NFD'), dialect: 'south' });
  assert.equal(res.statusCode, 201, res.body);
  const entry = res.json();
  assert.equal(entry.text, 'Tôi ăn cơm');
  assert.equal(entry.status, 'in_review');
  assert.equal(entry.origin, 'worker');
  assert.equal(entry.needsHuman, false);
  assert.deepEqual(tts.calls, [{ text: 'Tôi ăn cơm', dialect: 'south' }]);
  const [audit] = await db.select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.action, 'content.audio_synthesize'));
  assert.equal(audit.targetId, entry.id);

  for (const dialect of ['central', 'south']) {
    const intro = await call(editor, '/audio/synthesize', { text: 'bò', dialect });
    assert.equal(intro.statusCode, 201, intro.body);
    assert.equal(intro.json().needsHuman, true);
    assert.deepEqual(tts.calls.at(-1), { text: 'bò', dialect });
    const approved = await call(reviewer, `/audio/${intro.json().id}/approve`);
    assert.equal(approved.statusCode, 200, approved.body);
    const packs = await db.transaction((tx) => buildAudioMap(tx, BUNDLED));
    assert.equal(packs[`u0a-${dialect}`]?.['bò'], intro.json().key);
    assert.equal(packs['u0a-north']?.['bò'], undefined);
  }

  // tiếng một âm tiết và miền Trung luôn cần người nghe (luật D9)
  assert.equal((await call(editor, '/audio/synthesize', { text: 'cá', dialect: 'north' })).json().needsHuman, true);
  assert.equal((await call(editor, '/audio/synthesize', { text: 'Tôi ăn cơm', dialect: 'central' })).json().needsHuman, true);

  // người khác duyệt được; người bấm tạo thì không tự duyệt bản của mình
  const approved = await call(reviewer, `/audio/${entry.id}/approve`);
  assert.equal(approved.statusCode, 200, approved.body);
  const own = (await call(reviewer, '/audio/synthesize', { text: 'Bạn ăn cơm', dialect: 'south' })).json();
  const self = await call(reviewer, `/audio/${own.id}/approve`);
  assert.equal(self.statusCode, 403, self.body);
  assert.deepEqual(await db.select().from(schema.contentJobs), []);
});

test('Gói âm thanh miền Trung dùng bản Bắc đã duyệt khi thiếu bản Trung ở unit Nhập môn', async (t) => {
  const { db, editor, reviewer, call } = await context(t, fakeTts());
  const introText = 'bò';
  const regularText = speakableTexts('u1', 'central')[0];
  assert.ok(regularText);

  const northKeys = new Map();
  for (const text of [introText, regularText]) {
    const created = await call(editor, '/audio/synthesize', { text, dialect: 'north' });
    assert.equal(created.statusCode, 201, created.body);
    const { id, key } = created.json();
    const approved = await call(reviewer, `/audio/${id}/approve`);
    assert.equal(approved.statusCode, 200, approved.body);
    northKeys.set(text, key);
  }

  const packs = await db.transaction((tx) => buildAudioMap(tx, BUNDLED));
  assert.equal(packs['u0a-central']?.[introText], northKeys.get(introText));
  assert.equal(packs['u1-central']?.[regularText], undefined);
});

test('Tạo âm thanh: chưa bật TTS => 503 tts_disabled; âm thanh quá dài => 422', async (t) => {
  const off = await context(t, null);
  const res = await off.call(off.editor, '/audio/synthesize', { text: 'Tôi ăn cơm', dialect: 'north' });
  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.json(), { error: 'tts_disabled' });
  assert.equal((await off.db.select().from(schema.contentAudio)).length, 0);
  assert.equal((await off.db.select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.action, 'content.audio_synthesize'))).length, 0);

  const long = await context(t, fakeTts(16));
  const tooLong = await long.call(long.editor, '/audio/synthesize', { text: 'Tôi ăn cơm', dialect: 'north' });
  assert.equal(tooLong.statusCode, 422, tooLong.body);
});

test('mặc định máy chủ: không khóa Gemini thì Tạo âm thanh dùng VieNeu trên máy; có khóa thì Gemini; TTS người học vẫn tắt; tắt được bằng cấu hình', async () => {
  const { loadConfig } = await import('../dist/config.js');
  const { createContentTtsProvider, createTtsProvider } = await import('../dist/providers/tts.js');
  const key = 'AIza' + 'x'.repeat(35);
  const none = loadConfig({ NODE_ENV: 'test' });
  assert.equal(none.CONTENT_TTS_PROVIDER, 'local');
  assert.equal(none.CONTENT_AI_IMPORT_ENABLED, false);
  assert.equal(createContentTtsProvider(none)?.name, 'vieneu-local', 'không cần khóa: dùng VieNeu-TTS chạy trên máy');
  assert.equal(createTtsProvider(none), null, 'TTS của người học vẫn tắt mặc định');

  const on = loadConfig({ NODE_ENV: 'test', GEMINI_API_KEY: key });
  assert.equal(on.CONTENT_TTS_PROVIDER, 'gemini');
  assert.equal(on.CONTENT_AI_IMPORT_ENABLED, true);
  assert.equal(createContentTtsProvider(on)?.name.startsWith('gemini'), true);
  assert.equal(createTtsProvider(on), null, 'TTS của người học (/v1/speech/synthesize) vẫn tắt mặc định');

  const off = loadConfig({ NODE_ENV: 'test', GEMINI_API_KEY: key, CONTENT_TTS_PROVIDER: 'none', CONTENT_AI_IMPORT_ENABLED: 'false' });
  assert.equal(createContentTtsProvider(off), null);
  assert.equal(off.CONTENT_AI_IMPORT_ENABLED, false);
  assert.equal(loadConfig({ NODE_ENV: 'test', LLM_CHAIN: 'groq' }).CONTENT_AI_IMPORT_ENABLED, true);
});

test('Tạo âm thanh mặc định không khóa gọi VieNeu trên máy; máy chủ đọc chưa chạy => 502 tts_unavailable kèm chỉ dẫn', async (t) => {
  const ctx = await makeAdminApp({ TTS_BASE_URL: 'http://127.0.0.1:9/v1' });
  t.after(() => ctx.close());
  await seedFromBundled(await ctx.db());
  await registerUser(ctx, 'soan.local');
  await grant(ctx, 'soan.local', 'editor');
  const headers = bearer((await enrollFully(ctx, 'soan.local')).accessToken);
  const res = await ctx.app.inject({ method: 'POST', url: '/admin/v1/content/audio/synthesize', headers, payload: { text: 'Tôi ăn cơm', dialect: 'north' } });
  assert.equal(res.statusCode, 502, res.body);
  assert.equal(res.json().error, 'tts_unavailable');
  assert.match(res.json().message ?? '', /Không kết nối được dịch vụ đọc/);
});
