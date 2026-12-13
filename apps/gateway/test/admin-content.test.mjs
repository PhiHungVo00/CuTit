import test, { after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { BUNDLED, setContentSource } from '@vietlearning/content';
import { schema } from '../dist/db/client.js';
import { seedFromBundled } from '../dist/services/content/seed.js';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from './admin-helpers.mjs';

const blobDir = mkdtempSync(join(tmpdir(), 'admin-content-blobs-'));
after(() => rmSync(blobDir, { recursive: true, force: true }));
afterEach(() => setContentSource(BUNDLED));

async function world() {
  const ctx = await makeAdminApp({ BLOB_DIR: blobDir });
  await seedFromBundled(await ctx.db(), { now: new Date('2026-12-09T00:00:00Z') });
  const staff = async (name, roles) => {
    const u = await registerUser(ctx, name);
    for (const r of roles) await grant(ctx, name, r);
    const e = await enrollFully(ctx, name);
    return { ...u, token: e.accessToken, h: bearer(e.accessToken) };
  };
  const call = (who, method, url, payload) => ctx.app.inject({ method, url: `/admin/v1/content${url}`, headers: who.h, payload });
  return { ctx, staff, call };
}
const word = (vi = 'quả táo', en = 'apple') => ({ vi, en });
const audits = async (ctx, action) => (await ctx.db()).select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.action, action));

test('xem trước không ghi, phát hành theo quyền; quay lại tạo bản mới và có nhật ký', async () => {
  const { ctx, staff, call } = await world();
  try {
    const editor = await staff('bien.tap', ['editor']);
    const reviewer = await staff('duyet.1', ['reviewer']);
    const owner = await staff('chu.app', ['owner']);
    for (const [method, path] of [['GET', '/release/preview'], ['GET', '/releases'], ['POST', '/release']]) {
      assert.equal((await call(editor, method, path)).statusCode, 403);
    }
    const d = await ctx.db();
    const created = await call(editor, 'POST', '/items', { kind: 'word', doc: word() });
    const id = created.json().current.id;
    assert.equal((await call(editor, 'POST', `/items/${id}/submit`)).statusCode, 200);
    assert.equal((await call(reviewer, 'POST', `/items/${id}/approve`)).statusCode, 200);
    const first = await call(reviewer, 'GET', '/release/preview');
    assert.equal(first.statusCode, 200, first.body);
    assert.ok(first.json().changedUnits.length > 0);
    assert.ok(first.json().added.some((item) => item.id === id));
    assert.equal((await d.select().from(schema.contentReleases)).length, 0);
    assert.equal((await audits(ctx, 'content.publish')).length, 0);
    const published = await call(reviewer, 'POST', '/release');
    assert.equal(published.statusCode, 200, published.body);
    assert.equal(published.json().version, 1);
    const same = (await call(reviewer, 'GET', '/release/preview')).json();
    assert.deepEqual([same.changedUnits, same.added, same.deprecated, same.errors], [[], [], [], []]);

    assert.equal((await call(reviewer, 'POST', `/items/${id}/deprecate`)).statusCode, 200);
    assert.ok((await call(reviewer, 'GET', '/release/preview')).json().deprecated.some((item) => item.id === id));
    assert.equal((await call(reviewer, 'POST', '/release')).json().version, 2);
    assert.equal((await call(reviewer, 'POST', '/releases/1/rollback')).statusCode, 403);
    assert.equal((await call(owner, 'POST', '/releases/999/rollback')).statusCode, 404);
    assert.equal((await call(owner, 'POST', '/releases/1.5/rollback')).statusCode, 400);
    const rolledBack = await call(owner, 'POST', '/releases/1/rollback');
    assert.equal(rolledBack.statusCode, 200, rolledBack.body);
    assert.equal(rolledBack.json().version, 3);
    const history = (await call(reviewer, 'GET', '/releases')).json().items;
    assert.deepEqual(history.map((r) => [r.version, r.rolledBackFrom]), [[3, 1], [2, null], [1, null]]);
    assert.equal(history[0].publishedByShort, owner.userId.slice(0, 8));
    const releases = await d.select().from(schema.contentReleases).orderBy(schema.contentReleases.version);
    assert.deepEqual(releases[2].snapshot, releases[0].snapshot);
    assert.deepEqual(releases[2].audioMap, releases[0].audioMap);
    assert.equal((await audits(ctx, 'content.publish')).length, 2);
    assert.equal((await audits(ctx, 'content.rollback'))[0].targetId, '3');
  } finally { await ctx.close(); }
});

test('xem trước và phát hành cùng báo lỗi chặn, không tạo bản hay nhật ký', async () => {
  const { ctx, staff, call } = await world();
  try {
    const reviewer = await staff('duyet.1', ['reviewer']);
    const d = await ctx.db();
    await d.update(schema.contentEntries).set({ doc: { ...BUNDLED.words[0], image: 'm99999' } }).where(eq(schema.contentEntries.id, BUNDLED.words[0].id));
    const preview = await call(reviewer, 'GET', '/release/preview');
    assert.equal(preview.statusCode, 200, preview.body);
    const { id, vi } = BUNDLED.words[0];
    assert.deepEqual(preview.json().errors.find((e) => e.from === id && e.to === 'm99999'), {
      from: id, to: 'm99999', reason: 'broken_ref', itemId: id, label: vi
    });
    const release = await call(reviewer, 'POST', '/release');
    assert.equal(release.statusCode, 422, release.body);
    assert.deepEqual(release.json().errors, preview.json().errors);
    assert.equal((await d.select().from(schema.contentReleases)).length, 0);
    assert.equal((await audits(ctx, 'content.publish')).length, 0);
  } finally { await ctx.close(); }
});

test('editor tạo từ: mã w<n>, draft, bỏ id/reviewed client gửi; có dòng nhật ký', async () => {
  const { ctx, staff, call } = await world();
  try {
    const ed = await staff('bien.tap', ['editor']);
    const r = await call(ed, 'POST', '/items', { kind: 'word', doc: { ...word(), id: 'w1', reviewed: true } });
    assert.equal(r.statusCode, 200, r.body);
    const cur = r.json().current;
    assert.match(cur.id, /^w\d+$/);
    assert.notEqual(cur.id, 'w1');
    assert.equal(cur.status, 'draft');
    assert.equal(cur.rev, 1);
    assert.equal(cur.doc.reviewed, false);
    assert.equal(cur.doc.id, cur.id);
    const a = await audits(ctx, 'content.create');
    assert.equal(a.length, 1);
    assert.equal(a[0].targetType, 'word');
    assert.equal(a[0].targetId, cur.id);
  } finally { await ctx.close(); }
});

test('vai trò: reviewer-only soạn được; editor không duyệt; support không thấy; duyệt chính mình bị chặn', async () => {
  const { ctx, staff, call } = await world();
  try {
    const rv = await staff('duyet.1', ['reviewer']);
    const rv2 = await staff('duyet.2', ['reviewer']);
    const ed = await staff('bien.tap', ['editor']);
    const sp = await staff('ho.tro', ['support']);
    const c = await call(rv, 'POST', '/items', { kind: 'word', doc: word() });
    assert.equal(c.statusCode, 200, c.body);
    const id = c.json().current.id;
    assert.equal((await call(rv, 'PUT', `/items/${id}`, { doc: word('quả mận', 'plum'), baseRev: 1 })).statusCode, 200);
    assert.equal((await call(rv, 'POST', `/items/${id}/submit`)).statusCode, 200);
    const self = await call(rv, 'POST', `/items/${id}/approve`);
    assert.equal(self.statusCode, 403);
    assert.equal(self.json().error, 'self_review');
    assert.equal((await call(ed, 'POST', `/items/${id}/approve`)).statusCode, 403);
    assert.equal((await call(sp, 'GET', '/items')).statusCode, 403);
    const ok = await call(rv2, 'POST', `/items/${id}/approve`);
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal(ok.json().current.status, 'approved');
    assert.equal(ok.json().current.doc.reviewed, true);
    assert.equal((await audits(ctx, 'content.approve')).length, 1);
  } finally { await ctx.close(); }
});

test('PUT: baseRev cũ 409; doc sai schema 422; trỏ mã không có 422 broken_ref', async () => {
  const { ctx, staff, call } = await world();
  try {
    const ed = await staff('bien.tap', ['editor']);
    const id = (await call(ed, 'POST', '/items', { kind: 'word', doc: word() })).json().current.id;
    assert.equal((await call(ed, 'PUT', `/items/${id}`, { doc: word('a', 'b'), baseRev: 7 })).statusCode, 409);
    const bad = await call(ed, 'PUT', `/items/${id}`, { doc: { vi: 1 }, baseRev: 1 });
    assert.equal(bad.statusCode, 422);
    assert.equal(bad.json().error, 'schema');
    assert.ok(bad.json().issues.length > 0);
    const syl = await call(ed, 'POST', '/items', { kind: 'syllable', doc: { onset: 'l1', rime: 'r1', tone: 'ngang', text: 'ba', image: 'm99999' } });
    assert.equal(syl.statusCode, 422, syl.body);
    assert.ok(['broken_ref', 'schema'].includes(syl.json().error));
    const word2 = await call(ed, 'POST', '/items', { kind: 'word', doc: { ...word(), image: 'm99999' } });
    assert.equal(word2.statusCode, 422, word2.body);
    assert.equal(word2.json().error, 'broken_ref');
    assert.equal(word2.json().refs[0].to, 'm99999');
  } finally { await ctx.close(); }
});

test('sửa mục đã duyệt: bản approved còn nguyên, thêm bản draft; reject rồi sửa tiếp tạo rev mới', async () => {
  const { ctx, staff, call } = await world();
  try {
    const ed = await staff('bien.tap', ['editor']);
    const rv = await staff('duyet.1', ['reviewer']);
    const put = await call(ed, 'PUT', '/items/w1', { doc: { vi: 'xin chào!', en: 'hello' }, baseRev: 1 });
    assert.equal(put.statusCode, 200, put.body);
    assert.equal(put.json().current.status, 'draft');
    assert.equal(put.json().current.rev, 2);
    assert.equal(put.json().approved.doc.vi, 'xin chào');
    await call(ed, 'POST', '/items/w1/submit');
    const rej = await call(rv, 'POST', '/items/w1/reject', { reason: 'thiếu dấu' });
    assert.equal(rej.statusCode, 200, rej.body);
    assert.equal(rej.json().current.rejectReason, 'thiếu dấu');
    const again = await call(ed, 'PUT', '/items/w1', { doc: { vi: 'xin chào', en: 'hello there' }, baseRev: 2 });
    assert.equal(again.statusCode, 200, again.body);
    assert.equal(again.json().current.rev, 3);
    assert.equal(again.json().current.status, 'draft');
    assert.equal(again.json().revisions.length, 3);
    // duyệt: bản cũ thành superseded
    await call(ed, 'POST', '/items/w1/submit');
    const ok = await call(rv, 'POST', '/items/w1/approve');
    assert.equal(ok.statusCode, 200, ok.body);
    assert.deepEqual(ok.json().revisions.map((r) => r.status), ['approved', 'rejected', 'superseded']);
  } finally { await ctx.close(); }
});

test('GET /items: q tìm không dấu (ca → cá, cà); lọc kind/status', async () => {
  const { ctx, staff, call } = await world();
  try {
    const ed = await staff('bien.tap', ['editor']);
    const a = (await call(ed, 'POST', '/items', { kind: 'word', doc: { vi: 'cá', en: 'fish-test' } })).json().current.id;
    const b = (await call(ed, 'POST', '/items', { kind: 'word', doc: { vi: 'cà', en: 'tomato-test' } })).json().current.id;
    const r = await call(ed, 'GET', '/items?kind=word&q=ca');
    assert.equal(r.statusCode, 200, r.body);
    const ids = r.json().items.map((i) => i.id);
    assert.ok(ids.includes(a) && ids.includes(b));
    const drafts = await call(ed, 'GET', '/items?kind=word&status=draft');
    assert.deepEqual(drafts.json().items.map((i) => i.id).sort(), [a, b].sort());
    assert.equal((await call(ed, 'GET', '/items?status=nope')).statusCode, 400);
    const d = await call(ed, 'GET', `/items/${a}`);
    assert.equal(d.statusCode, 200);
    assert.equal(d.json().approved, null);
    assert.equal((await call(ed, 'GET', '/items/zzz')).statusCode, 404);
  } finally { await ctx.close(); }
});

test('ngừng dùng: mục chưa phát hành bị xóa hẳn (trừ khi còn bị trỏ tới); mục đã phát hành chỉ đánh dấu', async () => {
  const { ctx, staff, call } = await world();
  try {
    const rv = await staff('duyet.1', ['reviewer']);
    const ed = await staff('bien.tap', ['editor']);
    const id = (await call(ed, 'POST', '/items', { kind: 'word', doc: word() })).json().current.id;
    const del = await call(rv, 'POST', `/items/${id}/deprecate`);
    assert.equal(del.statusCode, 200, del.body);
    assert.equal(del.json().removed, true);
    assert.equal((await call(ed, 'GET', `/items/${id}`)).statusCode, 404);
    // w1 đã nằm trong bản phát hành giả (ghi snapshot) ⇒ chỉ đánh dấu
    const d = await ctx.db();
    await d.insert(schema.contentReleases).values({ version: 1, publishedAt: new Date(), manifest: {}, snapshot: { ...BUNDLED, words: [{ id: 'w1', vi: 'xin chào', en: 'hello', reviewed: true }] }, audioMap: {} });
    const dep = await call(rv, 'POST', '/items/w1/deprecate');
    assert.equal(dep.statusCode, 200, dep.body);
    assert.equal(dep.json().removed, false);
    assert.equal(dep.json().entry.deprecated, true);
    assert.equal((await audits(ctx, 'content.deprecate')).length, 2);
    assert.equal((await call(ed, 'POST', '/items/w2/deprecate')).statusCode, 403);
  } finally { await ctx.close(); }
});

test('thao tác lỗi không để lại dòng nhật ký; nhật ký liệt kê được qua /audit (enum có content.*)', async () => {
  const { ctx, staff, call } = await world();
  try {
    const ed = await staff('bien.tap', ['editor']);
    const owner = await staff('chu.app', ['owner']);
    await call(ed, 'PUT', '/items/w1', { doc: { vi: 1 }, baseRev: 1 });
    assert.equal((await audits(ctx, 'content.update')).length, 0);
    await call(ed, 'POST', '/items', { kind: 'word', doc: word() });
    const list = await ctx.app.inject({ method: 'GET', url: '/admin/v1/audit', headers: owner.h });
    assert.equal(list.statusCode, 200, list.body);
    assert.ok(list.json().items.some((i) => i.action === 'content.create'));
  } finally { await ctx.close(); }
});
