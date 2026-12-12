import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { BUNDLED, setContentSource } from '@vietlearning/content';
import { createDbProvider, schema } from '../dist/db/client.js';
import { seedFromBundled } from '../dist/services/content/seed.js';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from './admin-helpers.mjs';

const alt = { altVi: 'Con bò', altEn: 'A cow' };
const credit = { ...alt, license: 'CC0', credit: 'Tác giả thử nghiệm' };

function upload(file, fields) {
  const boundary = 'task11-test';
  const field = (name, value) => Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
  );
  return {
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="cow.png"\r\nContent-Type: image/png\r\n\r\n`),
      file, Buffer.from('\r\n'),
      ...Object.entries(fields).map(([name, value]) => field(name, value)),
      Buffer.from(`--${boundary}--\r\n`),
    ]),
  };
}

test('Fluent, tải WebP, khởi động lại, duyệt và phát hành gói ảnh', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'content-media-'));
  const dbDir = join(dir, 'db');
  const blobDir = join(dir, 'blobs');
  const open = () => makeAdminApp({ BLOB_DIR: blobDir }, { dbp: createDbProvider({ PGLITE_DIR: dbDir }) });
  let ctx = await open();
  try {
    await seedFromBundled(await ctx.db());
    const staff = async (name, role) => {
      await registerUser(ctx, name);
      await grant(ctx, name, role);
      return bearer((await enrollFully(ctx, name)).accessToken);
    };
    const editor = await staff('tranh.bien.tap', 'reviewer');
    const reviewer = await staff('tranh.duyet', 'reviewer');
    const support = await staff('tranh.ho.tro', 'support');
    const call = (headers, method, path, payload) => ctx.app.inject({
      headers, method, url: '/admin/v1/content' + path, payload,
    });
    assert.equal((await call(support, 'GET', '/fluent?q=cow')).statusCode, 403);
    const search = await call(editor, 'GET', '/fluent?q=cow');
    assert.equal(search.statusCode, 200, search.body);
    assert.ok(search.json().items.some((item) => item.fluentName === 'Cow'));
    const fluent = await call(editor, 'POST', '/media/fluent', { ...alt, fluentName: 'Cow' });
    assert.equal(fluent.statusCode, 200, fluent.body);
    assert.match(fluent.json().current.doc.file, /^[a-f0-9]{64}\.svg$/);
    const png = await sharp({
      create: { width: 2000, height: 1000, channels: 3, background: '#f2a10a' },
    }).png().toBuffer();
    const post = (bytes, fields, actor = editor) => {
      const { headers, payload } = upload(bytes, fields);
      return call({ ...actor, ...headers }, 'POST', '/media/upload', payload);
    };
    assert.equal((await post(png, credit, support)).statusCode, 403);
    assert.equal((await post(Buffer.from('<svg/>'), credit)).statusCode, 415);
    assert.equal((await post(png, { ...credit, license: '' })).statusCode, 422);
    assert.equal((await post(Buffer.alloc(5 * 1024 * 1024 + 1), credit)).statusCode, 413);
    const result = await post(png, credit);
    assert.equal(result.statusCode, 200, result.body);
    const { id, status, doc } = result.json().current;
    assert.equal(status, 'draft');
    assert.match(doc.file, /^[a-f0-9]{64}\.webp$/);
    const stored = await readFile(join(blobDir, 'content/media', doc.file));
    const { format, width, height } = await sharp(stored).metadata();
    assert.deepEqual([format, width, height], ['webp', 256, 128]);
    const audits = await (await ctx.db()).select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.targetId, id));
    assert.ok(audits.some((row) => row.action === 'content.create'));
    await ctx.close();
    ctx = await open();
    const step = async (actor, item, action) => {
      const res = await call(actor, 'POST', `/items/${item}/${action}`);
      assert.equal(res.statusCode, 200, res.body);
    };
    await step(editor, id, 'submit');
    assert.equal((await call(editor, 'POST', `/items/${id}/approve`)).statusCode, 403);
    await step(reviewer, id, 'approve');
    const unit = BUNDLED.course.units.find((u) => u.reviewed !== false && u.lessons.some(
      (l) => l.exercises.some((e) => e.type === 'listen' || e.type === 'meaning'),
    ));
    const exercise = unit.lessons.flatMap((l) => l.exercises).find((e) => e.type === 'listen' || e.type === 'meaning');
    const word = BUNDLED.words.find((w) => w.id === exercise.word);
    const changed = await call(editor, 'PUT', `/items/${word.id}`, { baseRev: 1, doc: { ...word, image: id } });
    assert.equal(changed.statusCode, 200, changed.body);
    await step(editor, word.id, 'submit');
    await step(reviewer, word.id, 'approve');
    const published = await call(reviewer, 'POST', '/release');
    assert.equal(published.statusCode, 200, published.body);
    const pack = await ctx.app.inject(`/media/packs/${unit.id}.json`);
    assert.equal(pack.statusCode, 200, pack.body);
    assert.equal(pack.json().items[id], doc.file);
    const image = await ctx.app.inject(`/media/${doc.file}`);
    assert.deepEqual(image.rawPayload, stored);
  } finally {
    await ctx.close();
    setContentSource(BUNDLED);
    await rm(dir, { recursive: true, force: true });
  }
});
