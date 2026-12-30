import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { asc, eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { runNextImport } from '../dist/jobs/contentJobs.js';
import { createBlobStore } from '../dist/services/blob/index.js';
import { imageFileName, normalizeImage } from '../dist/services/content/images.js';
import { seedFromBundled } from '../dist/services/content/seed.js';
import { bearer, enrollFully, grant, makeAdminApp } from './admin-helpers.mjs';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Tạo tệp ZIP không nén (STORE) để kiểm thử luồng nhập ZIP mà không cần gói phụ. */
function makeZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const size = data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(size, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    localParts.push(local, nameBuf, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(size, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + size;
  }
  const cd = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, cd, eocd]);
}

async function makePng(background) {
  return sharp({ create: { width: 32, height: 32, channels: 3, background } }).png().toBuffer();
}

async function mediaImportContext(t) {
  const directory = await mkdtemp(join(tmpdir(), 'cutit-import-media-review-'));
  const blob = createBlobStore({ BLOB_DIR: directory, BLOB_PROVIDER: 'fs' });
  const ctx = await makeAdminApp({ BLOB_DIR: directory }, { blob });
  t.after(async () => {
    await ctx.close();
    await rm(directory, { recursive: true, force: true });
  });
  const db = await ctx.db();
  await seedFromBundled(db);
  async function staff(name, role) {
    const { userId } = await grant(ctx, name, role);
    const { accessToken } = await enrollFully(ctx, name);
    return { userId, headers: bearer(accessToken) };
  }
  const editor = await staff('tranh.bien.tap', 'editor');
  const importer = await staff('tranh.nhap.duyet', 'reviewer');
  const secondReviewer = await staff('tranh.duyet.hai', 'reviewer');
  const call = (actor, method, path, payload, extraHeaders = {}) => ctx.app.inject({
    method,
    url: '/admin/v1/content' + path,
    payload,
    headers: { ...actor.headers, ...extraHeaders },
  });
  async function uploadApprovedMedia(actor, png, alt) {
    const boundary = 'test-media-upload-boundary';
    const field = (name, value) => Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
    );
    const payload = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="image.png"\r\nContent-Type: image/png\r\n\r\n`),
      png,
      Buffer.from('\r\n'),
      field('altVi', alt.altVi),
      field('altEn', alt.altEn),
      Buffer.from(`--${boundary}--\r\n`),
    ]);
    const res = await call(actor, 'POST', '/media/upload', payload, {
      'content-type': 'multipart/form-data; boundary=' + boundary,
    });
    assert.equal(res.statusCode, 200, res.body);
    return res.json().current;
  }
  async function previewZip(actor, rows, imageEntries, filename = 'media.zip') {
    const zip = makeZip([
      { name: 'items.json', data: Buffer.from(JSON.stringify(rows), 'utf8') },
      ...imageEntries,
    ]);
    const boundary = 'test-media-zip-boundary';
    const payload = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/zip\r\n\r\n`),
      zip,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const uploadRes = await call(actor, 'POST', '/import', payload, {
      'content-type': 'multipart/form-data; boundary=' + boundary,
    });
    assert.equal(uploadRes.statusCode, 202, uploadRes.body);
    const { jobId } = uploadRes.json();
    await runNextImport(db, blob, ctx.clock);
    const ready = await call(actor, 'GET', '/import/' + jobId);
    assert.equal(ready.statusCode, 200, ready.body);
    return { jobId, path: '/import/' + jobId, key: `content/import/${jobId}.zip`, ...ready.json() };
  }
  const revisionsOf = (id) => db.select().from(schema.contentEntries)
    .where(eq(schema.contentEntries.id, id))
    .orderBy(asc(schema.contentEntries.rev));
  return { db, blob, editor, importer, secondReviewer, call, uploadApprovedMedia, previewZip, revisionsOf };
}

test('nhập ZIP đổi tệp của tranh đã duyệt: tạo bản draft (reviewed=false), giữ nguyên approved cũ, chặn tự duyệt', async (t) => {
  const { blob, editor, importer, secondReviewer, call, uploadApprovedMedia, previewZip, revisionsOf } = await mediaImportContext(t);
  const pngA = await makePng('#e53935');
  const pngB = await makePng('#1e88e5');
  const expectedFileB = imageFileName(await normalizeImage(pngB), 'webp');

  const initial = await uploadApprovedMedia(editor, pngA, { altVi: 'Quả đỏ', altEn: 'Red fruit' });
  const mediaId = initial.id;
  const fileA = initial.doc.file;
  assert.notEqual(expectedFileB, fileA);
  assert.equal(initial.status, 'approved');
  assert.equal(await blob.exists('content/media/' + fileA), true);

  const job = await previewZip(importer, [
    { kind: 'media', doc: { id: mediaId, altVi: 'Quả đỏ', altEn: 'Red fruit', imageFile: 'images/new.png' } },
  ], [{ name: 'images/new.png', data: pngB }]);
  assert.equal(job.status, 'ready', job.error);
  assert.deepEqual(job.result.errors, []);
  assert.deepEqual(job.result.added, []);
  assert.equal(job.result.changed.length, 1);
  assert.equal(job.result.changed[0].id, mediaId);
  assert.deepEqual(job.result.images, [1]);

  const acceptedRes = await call(importer, 'POST', job.path + '/accept', { rows: [1] });
  assert.equal(acceptedRes.statusCode, 200, acceptedRes.body);
  const accepted = acceptedRes.json();
  assert.deepEqual(accepted.drafts, [mediaId]);
  assert.equal(accepted.approvedMedia, undefined);

  const rows = await revisionsOf(mediaId);
  assert.equal(rows.length, 2);
  const [oldRow, newRow] = rows;
  assert.equal(oldRow.rev, 1);
  assert.equal(oldRow.status, 'approved');
  assert.equal(oldRow.doc.file, fileA);
  assert.equal(oldRow.doc.reviewed, true);
  assert.equal(oldRow.reviewedBy, editor.userId);

  assert.equal(newRow.rev, 2);
  assert.equal(newRow.status, 'draft');
  assert.equal(newRow.origin, 'import:zip');
  assert.equal(newRow.doc.file, expectedFileB);
  assert.equal(newRow.doc.reviewed, false);
  assert.equal(newRow.editedBy, importer.userId);
  assert.equal(newRow.reviewedBy, null);
  assert.equal(newRow.reviewedAt, null);

  assert.equal(await blob.exists('content/media/' + fileA), true);
  assert.equal(await blob.exists('content/media/' + expectedFileB), true);
  assert.equal(await blob.exists(job.key), false);

  const detailRes = await call(importer, 'GET', `/items/${mediaId}`);
  assert.equal(detailRes.statusCode, 200, detailRes.body);
  const detail = detailRes.json();
  assert.equal(detail.approved.rev, 1);
  assert.equal(detail.approved.doc.file, fileA);
  assert.equal(detail.current.rev, 2);
  assert.equal(detail.current.status, 'draft');
  assert.equal(detail.current.doc.reviewed, false);

  const submitRes = await call(importer, 'POST', `/items/${mediaId}/submit`, { baseHash: detail.current.hash });
  assert.equal(submitRes.statusCode, 200, submitRes.body);
  assert.equal(submitRes.json().current.status, 'in_review');

  const inReviewHash = submitRes.json().current.hash;
  const selfApprove = await call(importer, 'POST', `/items/${mediaId}/approve`, { baseHash: inReviewHash });
  assert.equal(selfApprove.statusCode, 403, selfApprove.body);
  assert.equal(selfApprove.json().error, 'self_review');

  const approvedRes = await call(secondReviewer, 'POST', `/items/${mediaId}/approve`, { baseHash: inReviewHash });
  assert.equal(approvedRes.statusCode, 200, approvedRes.body);
  assert.equal(approvedRes.json().current.rev, 2);
  assert.equal(approvedRes.json().current.status, 'approved');
  assert.equal(approvedRes.json().current.doc.file, expectedFileB);
  assert.equal(approvedRes.json().current.doc.reviewed, true);
  assert.deepEqual(approvedRes.json().revisions.map((r) => [r.rev, r.status]), [[2, 'approved'], [1, 'superseded']]);
});

test('nhập ZIP tranh hoàn toàn mới: giữ hành vi tự duyệt hiện tại', async (t) => {
  const { blob, importer, call, previewZip, revisionsOf } = await mediaImportContext(t);
  const pngNew = await makePng('#43a047');
  const expectedFile = imageFileName(await normalizeImage(pngNew), 'webp');

  const job = await previewZip(importer, [
    { kind: 'media', doc: { altVi: 'Tranh mới', altEn: 'New image', imageFile: 'images/brand-new.png' } },
  ], [{ name: 'images/brand-new.png', data: pngNew }]);
  assert.equal(job.status, 'ready', job.error);
  assert.deepEqual(job.result.errors, []);
  assert.equal(job.result.added.length, 1);
  assert.deepEqual(job.result.changed, []);
  assert.deepEqual(job.result.images, [1]);

  const acceptedRes = await call(importer, 'POST', job.path + '/accept', { rows: [1] });
  assert.equal(acceptedRes.statusCode, 200, acceptedRes.body);
  const accepted = acceptedRes.json();
  assert.deepEqual(accepted.drafts, []);
  assert.equal(accepted.approvedMedia.length, 1);

  const [row] = await revisionsOf(accepted.approvedMedia[0]);
  assert.equal(row.rev, 1);
  assert.equal(row.status, 'approved');
  assert.equal(row.origin, 'import:zip');
  assert.equal(row.doc.file, expectedFile);
  assert.equal(row.doc.reviewed, true);
  assert.equal(row.reviewedBy, importer.userId);
  assert.equal(await blob.exists('content/media/' + expectedFile), true);
  assert.equal(await blob.exists(job.key), false);
});

test('nhập ZIP tranh đã duyệt với tệp không đổi (cùng file): giữ hành vi hiện tại', async (t) => {
  const { blob, editor, importer, call, uploadApprovedMedia, previewZip, revisionsOf } = await mediaImportContext(t);
  const pngA = await makePng('#f2a10a');
  const initial = await uploadApprovedMedia(editor, pngA, { altVi: 'Ảnh gốc', altEn: 'Original image' });
  const mediaId = initial.id;
  const fileA = initial.doc.file;

  // Cùng tệp và cùng mô tả: nằm trong unchanged, không tạo bản mới.
  const sameMetaJob = await previewZip(importer, [
    { kind: 'media', doc: { id: mediaId, altVi: 'Ảnh gốc', altEn: 'Original image', imageFile: 'images/same.png' } },
  ], [{ name: 'images/same.png', data: pngA }]);
  assert.equal(sameMetaJob.status, 'ready', sameMetaJob.error);
  assert.deepEqual(sameMetaJob.result.errors, []);
  assert.deepEqual(sameMetaJob.result.added, []);
  assert.deepEqual(sameMetaJob.result.changed, []);
  assert.deepEqual(sameMetaJob.result.unchanged, [{ row: 1, id: mediaId, kind: 'media' }]);
  assert.equal(sameMetaJob.result.images, undefined);
  assert.equal(await blob.exists(sameMetaJob.key), false);

  // Cùng tệp nhưng đổi mô tả: giữ hành vi tự duyệt hiện tại như updateItem.
  const altChangedJob = await previewZip(importer, [
    { kind: 'media', doc: { id: mediaId, altVi: 'Ảnh gốc mô tả mới', altEn: 'Original image', imageFile: 'images/same.png' } },
  ], [{ name: 'images/same.png', data: pngA }]);
  assert.equal(altChangedJob.status, 'ready', altChangedJob.error);
  assert.deepEqual(altChangedJob.result.errors, []);
  assert.equal(altChangedJob.result.changed.length, 1);
  assert.deepEqual(altChangedJob.result.images, [1]);

  const acceptedRes = await call(importer, 'POST', altChangedJob.path + '/accept', { rows: [1] });
  assert.equal(acceptedRes.statusCode, 200, acceptedRes.body);
  const accepted = acceptedRes.json();
  assert.deepEqual(accepted.drafts, []);
  assert.deepEqual(accepted.approvedMedia, [mediaId]);

  const rows = await revisionsOf(mediaId);
  assert.equal(rows.length, 2);
  const [oldRow, newRow] = rows;
  assert.equal(oldRow.rev, 1);
  assert.equal(oldRow.status, 'superseded');
  assert.equal(newRow.rev, 2);
  assert.equal(newRow.status, 'approved');
  assert.equal(newRow.origin, 'import:zip');
  assert.equal(newRow.doc.file, fileA);
  assert.equal(newRow.doc.altVi, 'Ảnh gốc mô tả mới');
  assert.equal(newRow.doc.reviewed, true);
  assert.equal(newRow.reviewedBy, importer.userId);
  assert.equal(await blob.exists(altChangedJob.key), false);
});

test('người khác hỏi trạng thái không làm hết hạn lượt nhập ZIP của người tạo', async (t) => {
  const { db, blob, importer, secondReviewer, call, previewZip } = await mediaImportContext(t);
  const job = await previewZip(importer, [
    { kind: 'media', doc: { altVi: 'Quả xanh', altEn: 'Blue fruit', imageFile: 'images/new.png' } },
  ], [{ name: 'images/new.png', data: await makePng('#1e88e5') }]);
  await db.update(schema.contentJobs).set({ updatedAt: new Date(0) }).where(eq(schema.contentJobs.id, job.jobId));

  assert.equal((await call(secondReviewer, 'GET', job.path)).statusCode, 404);
  assert.equal(await blob.exists(job.key), true);

  const own = await call(importer, 'GET', job.path);
  assert.equal(own.json().error, 'import_expired');
  assert.equal(await blob.exists(job.key), false);
});
