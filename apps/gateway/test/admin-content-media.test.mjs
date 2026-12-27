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

test('Fluent và ảnh tải lên tự duyệt, lưu qua khởi động lại và phát hành gói ảnh', async () => {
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
    const editor = await staff('tranh.bien.tap', 'editor');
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
    const fluentItem = fluent.json().current;
    assert.deepEqual(fluent.json().approved, fluentItem);
    assert.equal(fluentItem.status, 'approved');
    assert.equal(fluentItem.doc.reviewed, true);
    assert.equal(fluentItem.doc.license, 'MIT');
    assert.equal(fluentItem.doc.credit, 'Microsoft Fluent Emoji');
    assert.match(fluentItem.doc.file, /^[a-f0-9]{64}\.svg$/);
    const auditsFor = async (id) => (await ctx.db()).select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.targetId, id));
    assert.ok((await auditsFor(fluentItem.id)).some((row) => row.action === 'content.create' && row.meta.status === 'approved'));
    const png = await sharp({
      create: { width: 2000, height: 1000, channels: 3, background: '#f2a10a' },
    }).png().toBuffer();
    const post = (bytes, fields, actor = editor) => {
      const { headers, payload } = upload(bytes, fields);
      return call({ ...actor, ...headers }, 'POST', '/media/upload', payload);
    };
    assert.equal((await post(png, alt, support)).statusCode, 403);
    assert.equal((await post(Buffer.from('<svg/>'), alt)).statusCode, 415);
    assert.equal((await post(png, { ...alt, altVi: '' })).statusCode, 422);
    assert.equal((await post(Buffer.alloc(5 * 1024 * 1024 + 1), alt)).statusCode, 413);
    const result = await post(png, alt);
    assert.equal(result.statusCode, 200, result.body);
    const { id, status, doc } = result.json().current;
    assert.equal(status, 'approved');
    assert.deepEqual(result.json().approved, result.json().current);
    assert.equal(doc.reviewed, true);
    assert.equal(doc.license, undefined);
    assert.equal(doc.credit, undefined);
    assert.match(doc.file, /^[a-f0-9]{64}\.webp$/);
    const stored = await readFile(join(blobDir, 'content/media', doc.file));
    const { format, width, height } = await sharp(stored).metadata();
    assert.deepEqual([format, width, height], ['webp', 256, 128]);
    assert.ok((await auditsFor(id)).some((row) => row.action === 'content.create' && row.meta.status === 'approved'));
    await ctx.close();
    ctx = await open();
    const step = async (actor, item, action) => {
      const res = await call(actor, 'POST', `/items/${item}/${action}`, { baseHash: (await call(actor, 'GET', `/items/${item}`)).json().current.hash });
      assert.equal(res.statusCode, 200, res.body);
      return res.json().current;
    };
    const detail = await call(editor, 'GET', `/items/${id}`);
    assert.equal(detail.json().approved.status, 'approved');
    const noSubmit = await call(editor, 'POST', `/items/${id}/submit`, { baseHash: detail.json().current.hash });
    assert.equal(noSubmit.statusCode, 409, noSubmit.body);
    assert.equal(noSubmit.json().error, 'bad_state');
    const edit = await call(editor, 'PUT', `/items/${id}`, { baseRev: 1, baseHash: detail.json().current.hash, doc: { ...doc, altVi: 'Bò sữa' } });
    assert.equal(edit.statusCode, 200, edit.body);
    assert.equal(edit.json().approved.rev, 2);
    assert.deepEqual(edit.json().revisions.map((revision) => revision.status), ['approved', 'superseded']);
    assert.ok((await auditsFor(id)).some((row) => row.action === 'content.update' && row.meta.status === 'approved'));
    const unit = BUNDLED.course.units.find((u) => u.reviewed !== false && u.lessons.some(
      (l) => l.exercises.some((e) => e.type === 'listen' || e.type === 'meaning'),
    ));
    const exercise = unit.lessons.flatMap((l) => l.exercises).find((e) => e.type === 'listen' || e.type === 'meaning');
    const word = BUNDLED.words.find((w) => w.id === exercise.word);
    const wordHash = (await call(editor, 'GET', `/items/${word.id}`)).json().current.hash;
    const changed = await call(editor, 'PUT', `/items/${word.id}`, { baseRev: 1, baseHash: wordHash, doc: { ...word, image: id } });
    assert.equal(changed.statusCode, 200, changed.body);
    assert.equal(changed.json().current.status, 'draft');
    await step(editor, word.id, 'submit');
    await step(reviewer, word.id, 'approve');
    const published = await call(reviewer, 'POST', '/release');
    assert.equal(published.statusCode, 200, published.body);
    const pack = await ctx.app.inject(`/media/packs/${unit.id}.json`);
    assert.equal(pack.statusCode, 200, pack.body);
    assert.equal(pack.json().items[id], doc.file);
    const image = await ctx.app.inject(`/media/${doc.file}`);
    assert.deepEqual(image.rawPayload, stored);
    // Xem trước cần phiên quản trị; không có token thì 401, support thì 403.
    assert.equal((await ctx.app.inject(`/admin/v1/content/media/${doc.file}`)).statusCode, 401);
    assert.equal((await call(support, 'GET', `/media/${doc.file}`)).statusCode, 403);
    const preview = await call(editor, 'GET', `/media/${doc.file}`);
    assert.equal(preview.statusCode, 200, preview.body);
    assert.equal(preview.headers['cache-control'], 'no-store');
    assert.deepEqual(preview.rawPayload, stored);
    assert.equal((await call(editor, 'GET', '/media/not-a-file.webp')).statusCode, 404);
  } finally {
    await ctx.close();
    setContentSource(BUNDLED);
    await rm(dir, { recursive: true, force: true });
  }
});
