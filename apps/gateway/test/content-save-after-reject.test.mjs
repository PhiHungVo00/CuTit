import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { seedFromBundled } from '../dist/services/content/seed.js';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from './admin-helpers.mjs';

const blobDirOf = (root) => join(root, 'blobs');
const putBlob = (blobDir, rel, content) => {
  const file = join(blobDir, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
};

async function world(env = {}) {
  const root = mkdtempSync(join(tmpdir(), 'save-after-reject-'));
  const blobDir = blobDirOf(root);
  const audioDir = join(root, 'audio');
  const mediaDir = join(root, 'media');
  const ctx = await makeAdminApp({ BLOB_DIR: blobDir, TTS_AUDIO_DIR: audioDir, MEDIA_DIR: mediaDir, ...env });
  await seedFromBundled(await ctx.db());
  const staff = async (name, role) => {
    await registerUser(ctx, name);
    await grant(ctx, name, role);
    return bearer((await enrollFully(ctx, name)).accessToken);
  };
  const call = (headers, method, path, payload) => ctx.app.inject({
    headers, method, url: '/admin/v1/content' + path, payload,
  });
  const detail = async (headers, id) => {
    const res = await call(headers, 'GET', `/items/${id}`);
    assert.equal(res.statusCode, 200, res.body);
    return res.json();
  };
  return { root, blobDir, audioDir, mediaDir, ctx, staff, call, detail };
}

test('media: sau khi bản sửa bị từ chối, lưu theo current từ GET tạo draft mới, giữ bản duyệt cũ, gửi và duyệt lại được', async () => {
  const w = await world();
  try {
    const editor = await w.staff('bien.tap', 'editor');
    const reviewer = await w.staff('duyet.1', 'reviewer');
    const f1 = `${'a'.repeat(64)}.svg`;
    const f2 = `${'b'.repeat(64)}.svg`;
    const f3 = `${'c'.repeat(64)}.svg`;
    putBlob(w.blobDir, `content/media/${f1}`, '<svg>1</svg>');
    putBlob(w.blobDir, `content/media/${f2}`, '<svg>2</svg>');
    putBlob(w.blobDir, `content/media/${f3}`, '<svg>3</svg>');
    const doc = (file, altVi = 'Tranh thử') => ({ kind: 'image', source: 'other', altVi, altEn: 'Test art', file });

    // Tranh mới tạo được tự duyệt (rev 1 approved).
    const created = await w.call(editor, 'POST', '/items', { kind: 'media', doc: doc(f1) });
    assert.equal(created.statusCode, 200, created.body);
    const id = created.json().current.id;
    assert.equal(created.json().current.status, 'approved');
    assert.equal(created.json().current.rev, 1);

    // Đổi tệp tranh đã duyệt => rev 2 draft, gửi duyệt rồi bị từ chối.
    const edited = await w.call(editor, 'PUT', `/items/${id}`, {
      doc: doc(f2), baseRev: 1, baseHash: created.json().current.hash,
    });
    assert.equal(edited.statusCode, 200, edited.body);
    assert.equal(edited.json().current.status, 'draft');
    assert.equal(edited.json().current.rev, 2);

    const submitted = await w.call(editor, 'POST', `/items/${id}/submit`, { baseHash: edited.json().current.hash });
    assert.equal(submitted.statusCode, 200, submitted.body);
    const rejected = await w.call(reviewer, 'POST', `/items/${id}/reject`, {
      baseHash: submitted.json().current.hash, reason: 'tranh chưa đúng',
    });
    assert.equal(rejected.statusCode, 200, rejected.body);
    assert.equal(rejected.json().current.status, 'rejected');
    const rejectedRev = rejected.json().current.rev;

    // GET trả bản approved làm current dù bản rejected mới hơn.
    const afterReject = await w.detail(editor, id);
    assert.equal(afterReject.current.status, 'approved');
    assert.equal(afterReject.current.rev, 1);
    assert.ok(afterReject.approved);
    assert.equal(afterReject.approved.rev, 1);
    assert.equal(afterReject.approved.doc.file, f1);
    assert.ok(rejectedRev > afterReject.current.rev);

    // PUT với hash sai vẫn 409 stale và không thêm bản.
    const wrong = await w.call(editor, 'PUT', `/items/${id}`, {
      doc: doc(f3, 'Tranh sửa lại'), baseRev: afterReject.current.rev, baseHash: '0'.repeat(64),
    });
    assert.equal(wrong.statusCode, 409, wrong.body);
    assert.equal(wrong.json().error, 'stale');
    assert.equal((await w.detail(editor, id)).revisions.length, afterReject.revisions.length);

    // PUT với rev/hash của current từ GET => 200, tạo bản draft mới > bản rejected, bản approved cũ giữ nguyên.
    const saved = await w.call(editor, 'PUT', `/items/${id}`, {
      doc: doc(f3, 'Tranh sửa lại'), baseRev: afterReject.current.rev, baseHash: afterReject.current.hash,
    });
    assert.equal(saved.statusCode, 200, saved.body);
    const newDraft = saved.json().current;
    assert.equal(newDraft.status, 'draft');
    assert.ok(newDraft.rev > rejectedRev);
    assert.equal(newDraft.doc.file, f3);
    assert.equal(newDraft.doc.altVi, 'Tranh sửa lại');
    assert.equal(newDraft.doc.reviewed, false);
    assert.equal(saved.json().approved.rev, afterReject.approved.rev);
    assert.equal(saved.json().approved.hash, afterReject.approved.hash);
    assert.deepEqual(saved.json().approved.doc, afterReject.approved.doc);
    assert.equal(saved.json().revisions.find((r) => r.rev === rejectedRev)?.status, 'rejected');

    // Gửi duyệt và duyệt lại được.
    const resubmitted = await w.call(editor, 'POST', `/items/${id}/submit`, { baseHash: newDraft.hash });
    assert.equal(resubmitted.statusCode, 200, resubmitted.body);
    assert.equal(resubmitted.json().current.status, 'in_review');
    assert.equal(resubmitted.json().current.rev, newDraft.rev);

    const reapproved = await w.call(reviewer, 'POST', `/items/${id}/approve`, { baseHash: resubmitted.json().current.hash });
    assert.equal(reapproved.statusCode, 200, reapproved.body);
    assert.equal(reapproved.json().current.status, 'approved');
    assert.equal(reapproved.json().current.rev, newDraft.rev);
    assert.equal(reapproved.json().current.doc.file, f3);
    assert.equal(reapproved.json().current.doc.reviewed, true);
    assert.equal(reapproved.json().revisions.find((r) => r.rev === afterReject.approved.rev)?.status, 'superseded');
  } finally {
    await w.ctx.close();
    rmSync(w.root, { recursive: true, force: true });
  }
});

test('word: sau khi bản sửa bị từ chối, lưu theo current từ GET tạo draft mới, giữ bản duyệt cũ, gửi và duyệt lại được', async () => {
  const w = await world();
  try {
    const editor = await w.staff('bien.tap', 'editor');
    const reviewer = await w.staff('duyet.1', 'reviewer');

    // Tạo từ (rev 1 draft), gửi duyệt và duyệt => rev 1 approved.
    const created = await w.call(editor, 'POST', '/items', { kind: 'word', doc: { vi: 'quả táo', en: 'apple' } });
    assert.equal(created.statusCode, 200, created.body);
    const id = created.json().current.id;

    const firstSubmit = await w.call(editor, 'POST', `/items/${id}/submit`, { baseHash: created.json().current.hash });
    assert.equal(firstSubmit.statusCode, 200, firstSubmit.body);
    const firstApprove = await w.call(reviewer, 'POST', `/items/${id}/approve`, { baseHash: firstSubmit.json().current.hash });
    assert.equal(firstApprove.statusCode, 200, firstApprove.body);
    assert.equal(firstApprove.json().current.status, 'approved');
    assert.equal(firstApprove.json().current.rev, 1);

    // Sửa từ đã duyệt => rev 2 draft, gửi duyệt rồi bị từ chối.
    const edited = await w.call(editor, 'PUT', `/items/${id}`, {
      doc: { vi: 'quả lê', en: 'pear' }, baseRev: 1, baseHash: firstApprove.json().current.hash,
    });
    assert.equal(edited.statusCode, 200, edited.body);
    assert.equal(edited.json().current.status, 'draft');
    assert.equal(edited.json().current.rev, 2);

    const submitted = await w.call(editor, 'POST', `/items/${id}/submit`, { baseHash: edited.json().current.hash });
    assert.equal(submitted.statusCode, 200, submitted.body);
    const rejected = await w.call(reviewer, 'POST', `/items/${id}/reject`, {
      baseHash: submitted.json().current.hash, reason: 'sai nghĩa',
    });
    assert.equal(rejected.statusCode, 200, rejected.body);
    assert.equal(rejected.json().current.status, 'rejected');
    const rejectedRev = rejected.json().current.rev;

    // GET trả bản approved làm current dù bản rejected mới hơn.
    const afterReject = await w.detail(editor, id);
    assert.equal(afterReject.current.status, 'approved');
    assert.equal(afterReject.current.rev, 1);
    assert.ok(afterReject.approved);
    assert.equal(afterReject.approved.rev, 1);
    assert.equal(afterReject.approved.doc.vi, 'quả táo');
    assert.ok(rejectedRev > afterReject.current.rev);

    // PUT với hash sai vẫn 409 stale và không thêm bản.
    const wrong = await w.call(editor, 'PUT', `/items/${id}`, {
      doc: { vi: 'quả cam', en: 'orange' }, baseRev: afterReject.current.rev, baseHash: '0'.repeat(64),
    });
    assert.equal(wrong.statusCode, 409, wrong.body);
    assert.equal(wrong.json().error, 'stale');
    assert.equal((await w.detail(editor, id)).revisions.length, afterReject.revisions.length);

    // PUT với rev/hash của current từ GET => 200, tạo bản draft mới > bản rejected, bản approved cũ giữ nguyên.
    const saved = await w.call(editor, 'PUT', `/items/${id}`, {
      doc: { vi: 'quả cam', en: 'orange' }, baseRev: afterReject.current.rev, baseHash: afterReject.current.hash,
    });
    assert.equal(saved.statusCode, 200, saved.body);
    const newDraft = saved.json().current;
    assert.equal(newDraft.status, 'draft');
    assert.ok(newDraft.rev > rejectedRev);
    assert.equal(newDraft.doc.vi, 'quả cam');
    assert.equal(newDraft.doc.en, 'orange');
    assert.equal(saved.json().approved.rev, afterReject.approved.rev);
    assert.equal(saved.json().approved.hash, afterReject.approved.hash);
    assert.deepEqual(saved.json().approved.doc, afterReject.approved.doc);
    assert.equal(saved.json().revisions.find((r) => r.rev === rejectedRev)?.status, 'rejected');

    // Gửi duyệt và duyệt lại được.
    const resubmitted = await w.call(editor, 'POST', `/items/${id}/submit`, { baseHash: newDraft.hash });
    assert.equal(resubmitted.statusCode, 200, resubmitted.body);
    assert.equal(resubmitted.json().current.status, 'in_review');
    assert.equal(resubmitted.json().current.rev, newDraft.rev);

    const reapproved = await w.call(reviewer, 'POST', `/items/${id}/approve`, { baseHash: resubmitted.json().current.hash });
    assert.equal(reapproved.statusCode, 200, reapproved.body);
    assert.equal(reapproved.json().current.status, 'approved');
    assert.equal(reapproved.json().current.rev, newDraft.rev);
    assert.equal(reapproved.json().current.doc.vi, 'quả cam');
    assert.equal(reapproved.json().current.doc.en, 'orange');
    assert.equal(reapproved.json().revisions.find((r) => r.rev === afterReject.approved.rev)?.status, 'superseded');
  } finally {
    await w.ctx.close();
    rmSync(w.root, { recursive: true, force: true });
  }
});
