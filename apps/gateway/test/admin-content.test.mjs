import test, { after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { BUNDLED, CULTURE_CARDS, DIALECT_DICTIONARY, HONORIFIC_PAIRS_20, ROLEPLAY_SCENARIOS, getCultureCards, getDialectEntries, getHonorificPairs, getRoleplayScenarios, setContentSource } from '@vietlearning/content';
import { APP_PAGE_MESSAGES, appPageBaseHash } from '@vietlearning/content/pages';
import { schema } from '../dist/db/client.js';
import { seedFromBundled, seedLearnerContent } from '../dist/services/content/seed.js';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from './admin-helpers.mjs';

const blobDir = mkdtempSync(join(tmpdir(), 'admin-content-blobs-'));
after(() => rmSync(blobDir, { recursive: true, force: true }));
afterEach(() => setContentSource(BUNDLED));

async function world() {
  const ctx = await makeAdminApp({ BLOB_DIR: blobDir });
  await seedFromBundled(await ctx.db(), { now: new Date('2026-12-09T00:00:00Z') });
  const staff = async (name, roles) => {
    let userId;
    for (const r of roles) ({ userId } = await grant(ctx, name, r));
    const e = await enrollFully(ctx, name);
    return { userId, token: e.accessToken, h: bearer(e.accessToken) };
  };
  const call = (who, method, url, payload) => ctx.app.inject({ method, url: `/admin/v1/content${url}`, headers: who.h, payload });
  return { ctx, staff, call };
}
const word = (vi = 'quả táo', en = 'apple') => ({ vi, en });
const audits = async (ctx, action) => (await ctx.db()).select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.action, action));
const hashOf = async (call, who, id) => (await call(who, 'GET', `/items/${id}`)).json().current.hash;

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
    assert.equal((await call(editor, 'POST', `/items/${id}/submit`, { baseHash: created.json().current.hash })).statusCode, 200);
    assert.equal((await call(reviewer, 'POST', `/items/${id}/approve`, { baseHash: await hashOf(call, reviewer, id) })).statusCode, 200);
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

    assert.equal((await call(reviewer, 'POST', `/items/${id}/deprecate`, { baseHash: await hashOf(call, reviewer, id) })).statusCode, 200);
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
    const edited = await call(rv, 'PUT', `/items/${id}`, { doc: word('quả mận', 'plum'), baseRev: 1, baseHash: c.json().current.hash });
    assert.equal(edited.statusCode, 200, edited.body);
    assert.equal((await call(rv, 'POST', `/items/${id}/submit`, { baseHash: edited.json().current.hash })).statusCode, 200);
    const inReview = await hashOf(call, rv2, id);
    const self = await call(rv, 'POST', `/items/${id}/approve`, { baseHash: inReview });
    assert.equal(self.statusCode, 403);
    assert.equal(self.json().error, 'self_review');
    assert.equal((await call(ed, 'POST', `/items/${id}/approve`, { baseHash: inReview })).statusCode, 403);
    assert.equal((await call(sp, 'GET', '/items')).statusCode, 403);
    const ok = await call(rv2, 'POST', `/items/${id}/approve`, { baseHash: inReview });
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
    const created = (await call(ed, 'POST', '/items', { kind: 'word', doc: word() })).json().current;
    const id = created.id;
    const stale = await call(ed, 'PUT', `/items/${id}`, { doc: word('a', 'b'), baseRev: 7, baseHash: created.hash });
    assert.equal(stale.statusCode, 409);
    assert.equal(stale.json().error, 'stale');
    assert.equal(stale.json().currentRev, 1);
    assert.equal(stale.json().currentHash, created.hash);
    const bad = await call(ed, 'PUT', `/items/${id}`, { doc: { vi: 1 }, baseRev: 1, baseHash: created.hash });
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
    const put = await call(ed, 'PUT', '/items/w1', { doc: { vi: 'xin chào!', en: 'hello' }, baseRev: 1, baseHash: await hashOf(call, ed, 'w1') });
    assert.equal(put.statusCode, 200, put.body);
    assert.equal(put.json().current.status, 'draft');
    assert.equal(put.json().current.rev, 2);
    assert.equal(put.json().approved.doc.vi, 'xin chào');
    assert.equal((await call(ed, 'POST', '/items/w1/submit', { baseHash: put.json().current.hash })).statusCode, 200);
    const submitted = await hashOf(call, rv, 'w1');
    const rej = await call(rv, 'POST', '/items/w1/reject', { reason: 'thiếu dấu', baseHash: submitted });
    assert.equal(rej.statusCode, 200, rej.body);
    assert.equal(rej.json().current.rejectReason, 'thiếu dấu');
    const again = await call(ed, 'PUT', '/items/w1', { doc: { vi: 'xin chào', en: 'hello there' }, baseRev: 2, baseHash: rej.json().current.hash });
    assert.equal(again.statusCode, 200, again.body);
    assert.equal(again.json().current.rev, 3);
    assert.equal(again.json().current.status, 'draft');
    assert.equal(again.json().revisions.length, 3);
    // duyệt: bản cũ thành superseded
    assert.equal((await call(ed, 'POST', '/items/w1/submit', { baseHash: again.json().current.hash })).statusCode, 200);
    const ok = await call(rv, 'POST', '/items/w1/approve', { baseHash: await hashOf(call, rv, 'w1') });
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
    const created = (await call(ed, 'POST', '/items', { kind: 'word', doc: word() })).json().current;
    const id = created.id;
    // Thiếu baseHash ⇒ 400; baseHash cũ ⇒ 409 stale.
    assert.equal((await call(rv, 'POST', `/items/${id}/deprecate`)).statusCode, 400);
    assert.equal((await call(rv, 'POST', `/items/${id}/deprecate`, { baseHash: '0'.repeat(64) })).statusCode, 409);
    const del = await call(rv, 'POST', `/items/${id}/deprecate`, { baseHash: created.hash });
    assert.equal(del.statusCode, 200, del.body);
    assert.equal(del.json().removed, true);
    assert.equal((await call(ed, 'GET', `/items/${id}`)).statusCode, 404);
    // w1 đã nằm trong bản phát hành giả (ghi snapshot) ⇒ chỉ đánh dấu; baseHash lệch ⇒ 409.
    const d = await ctx.db();
    await d.insert(schema.contentReleases).values({ version: 1, publishedAt: new Date(), manifest: {}, snapshot: { ...BUNDLED, words: [{ id: 'w1', vi: 'xin chào', en: 'hello', reviewed: true }] }, audioMap: {} });
    assert.equal((await call(rv, 'POST', '/items/w1/deprecate', { baseHash: '0'.repeat(64) })).statusCode, 409);
    const dep = await call(rv, 'POST', '/items/w1/deprecate', { baseHash: await hashOf(call, rv, 'w1') });
    assert.equal(dep.statusCode, 200, dep.body);
    assert.equal(dep.json().removed, false);
    assert.equal(dep.json().entry.deprecated, true);
    const deprecateAudits = await audits(ctx, 'content.deprecate');
    assert.equal(deprecateAudits.length, 1);
    assert.equal(deprecateAudits[0].targetId, 'w1');
    assert.equal(deprecateAudits[0].meta.removed, false);
    const deleteAudits = await audits(ctx, 'content.delete');
    assert.equal(deleteAudits.length, 1);
    assert.equal(deleteAudits[0].targetId, id);
    assert.equal(deleteAudits[0].meta.removed, true);
    assert.equal(deleteAudits[0].meta.label, 'quả táo');
    assert.deepEqual(deleteAudits[0].meta.doc, created.doc);
    assert.equal((await call(ed, 'POST', '/items/w2/deprecate', { baseHash: await hashOf(call, ed, 'w2') })).statusCode, 403);
  } finally { await ctx.close(); }
});

test('dùng lại (restore) mục đã ngừng dùng: chỉ reviewer/owner, ghi content.restore, gỡ cờ trên cả bản duyệt và nháp', async () => {
  const { ctx, staff, call } = await world();
  try {
    const d = await ctx.db();
    const ed = await staff('bien.tap', ['editor']);
    const rv = await staff('duyet.1', ['reviewer']);
    const created = (await call(ed, 'POST', '/items', { kind: 'word', doc: word('quả nhãn', 'longan') })).json().current;
    const id = created.id;
    const sub1 = (await call(ed, 'POST', `/items/${id}/submit`, { baseHash: created.hash })).json().current;
    const app1 = (await call(rv, 'POST', `/items/${id}/approve`, { baseHash: sub1.hash })).json().current;
    await d.insert(schema.contentReleases).values({ version: 1, publishedAt: new Date(), manifest: {}, snapshot: { ...BUNDLED, words: [app1.doc] }, audioMap: {} });

    // Mục chưa bị ngừng dùng ⇒ 409 bad_state.
    assert.equal((await call(rv, 'POST', `/items/${id}/restore`, { baseHash: app1.hash })).statusCode, 409);

    // Tạo bản nháp sửa dở rồi ngừng dùng cả mục.
    const draft2 = (await call(ed, 'PUT', `/items/${id}`, { doc: word('quả nhãn lồng', 'longan'), baseRev: app1.rev, baseHash: app1.hash })).json().current;
    const dep = (await call(rv, 'POST', `/items/${id}/deprecate`, { baseHash: draft2.hash })).json();
    assert.equal(dep.removed, false);
    assert.equal(dep.entry.deprecated, true);

    // Editor không được dùng lại; hash cũ báo stale.
    assert.equal((await call(ed, 'POST', `/items/${id}/restore`, { baseHash: dep.entry.hash })).statusCode, 403);
    assert.equal((await call(rv, 'POST', `/items/${id}/restore`, { baseHash: '0'.repeat(64) })).statusCode, 409);

    // Reviewer dùng lại thành công, gỡ cờ deprecated trên cả bản approved lẫn bản draft.
    const restored = await call(rv, 'POST', `/items/${id}/restore`, { baseHash: dep.entry.hash });
    assert.equal(restored.statusCode, 200, restored.body);
    assert.equal(restored.json().current.deprecated, false);
    assert.equal(restored.json().approved.deprecated, false);

    const restoreAudits = await audits(ctx, 'content.restore');
    assert.equal(restoreAudits.length, 1);
    assert.equal(restoreAudits[0].targetId, id);
  } finally { await ctx.close(); }
});

test('ngừng dùng mục đã phát hành đang có bản nháp: không giấu bản nháp, duyệt bản nháp vẫn giữ deprecated', async () => {
  const { ctx, staff, call } = await world();
  try {
    const d = await ctx.db();
    const ed = await staff('bien.tap', ['editor']);
    const rv = await staff('duyet.1', ['reviewer']);
    const created = (await call(ed, 'POST', '/items', { kind: 'word', doc: word('quả xoài', 'mango') })).json().current;
    const id = created.id;
    const sub1 = (await call(ed, 'POST', `/items/${id}/submit`, { baseHash: created.hash })).json().current;
    const app1 = (await call(rv, 'POST', `/items/${id}/approve`, { baseHash: sub1.hash })).json().current;
    await d.insert(schema.contentReleases).values({ version: 1, publishedAt: new Date(), manifest: {}, snapshot: { ...BUNDLED, words: [app1.doc] }, audioMap: {} });

    // Tạo bản nháp mới và gửi duyệt trên mục đã phát hành.
    const draft = (await call(ed, 'PUT', `/items/${id}`, { doc: word('quả xoài chín', 'ripe mango'), baseRev: app1.rev, baseHash: app1.hash })).json().current;
    const sub2 = (await call(ed, 'POST', `/items/${id}/submit`, { baseHash: draft.hash })).json().current;

    // Dùng hash bản cũ (approved rev 1) phải trả 409 stale.
    assert.equal((await call(rv, 'POST', `/items/${id}/deprecate`, { baseHash: app1.hash })).statusCode, 409);

    // Ngừng dùng với hash bản hiện tại (in_review rev 2): đánh dấu cả bản duyệt lẫn bản đang sửa, không giấu bản nháp.
    const dep = await call(rv, 'POST', `/items/${id}/deprecate`, { baseHash: sub2.hash });
    assert.equal(dep.statusCode, 200, dep.body);
    assert.equal(dep.json().removed, false);
    assert.equal(dep.json().entry.rev, sub2.rev);
    assert.equal(dep.json().entry.status, 'in_review');
    assert.equal(dep.json().entry.deprecated, true);

    const detail = (await call(rv, 'GET', `/items/${id}`)).json();
    assert.equal(detail.current.rev, sub2.rev);
    assert.equal(detail.approved.rev, app1.rev);
    assert.equal(detail.approved.deprecated, true);

    // Duyệt bản nháp sau đó không được làm mục âm thầm sống lại.
    const approvedAfter = await call(rv, 'POST', `/items/${id}/approve`, { baseHash: detail.current.hash });
    assert.equal(approvedAfter.statusCode, 200, approvedAfter.body);
    assert.equal(approvedAfter.json().current.status, 'approved');
    assert.equal(approvedAfter.json().current.deprecated, true);
  } finally { await ctx.close(); }
});

test('ngừng dùng mục đã phát hành ngay sau khi từ chối bản sửa: chấp nhận baseHash của bản rejected', async () => {
  const { ctx, staff, call } = await world();
  try {
    const d = await ctx.db();
    const ed = await staff('bien.tap', ['editor']);
    const rv = await staff('duyet.1', ['reviewer']);
    const created = (await call(ed, 'POST', '/items', { kind: 'word', doc: word('quả ổi', 'guava') })).json().current;
    const id = created.id;
    const sub1 = (await call(ed, 'POST', `/items/${id}/submit`, { baseHash: created.hash })).json().current;
    const app1 = (await call(rv, 'POST', `/items/${id}/approve`, { baseHash: sub1.hash })).json().current;
    await d.insert(schema.contentReleases).values({ version: 1, publishedAt: new Date(), manifest: {}, snapshot: { ...BUNDLED, words: [app1.doc] }, audioMap: {} });

    const draft2 = (await call(ed, 'PUT', `/items/${id}`, { doc: word('quả ổi hồng', 'pink guava'), baseRev: app1.rev, baseHash: app1.hash })).json().current;
    const sub2 = (await call(ed, 'POST', `/items/${id}/submit`, { baseHash: draft2.hash })).json().current;
    const rej2 = (await call(rv, 'POST', `/items/${id}/reject`, { reason: 'chưa đúng', baseHash: sub2.hash })).json().current;

    // Hash rác vẫn bị 409; hash bản rejected mà POST /reject vừa trả về phải ngừng dùng được.
    assert.equal((await call(rv, 'POST', `/items/${id}/deprecate`, { baseHash: '0'.repeat(64) })).statusCode, 409);
    const dep = await call(rv, 'POST', `/items/${id}/deprecate`, { baseHash: rej2.hash });
    assert.equal(dep.statusCode, 200, dep.body);
    assert.equal(dep.json().removed, false);
    assert.equal(dep.json().entry.rev, app1.rev);
    assert.equal(dep.json().entry.deprecated, true);

    const detail = (await call(rv, 'GET', `/items/${id}`)).json();
    assert.equal(detail.approved.deprecated, true);
  } finally { await ctx.close(); }
});

test('dialogue mới qua API vượt qua d1..d30 của phương ngữ gốc', async () => {
  const { ctx, staff, call } = await world();
  try {
    await seedLearnerContent(await ctx.db());
    const ed = await staff('bien.tap', ['editor']);
    const r = await call(ed, 'POST', '/items', {
      kind: 'dialogue',
      doc: {
        unit: 'u1',
        aiScenarioId: 'sc5',
        title: 'Hội thoại thử',
        titleEn: 'Test dialogue',
        start: 'n1',
        nodes: [{ id: 'n1', cutit: 'Chào bạn', cutitEn: 'Hi', options: [{ text: 'Chào', textEn: 'Hi', next: 'end-ok' }, { text: 'Bỏ qua', textEn: 'Skip', next: 'end-retry' }] }],
      },
    });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().current.id, 'd31');
  } finally { await ctx.close(); }
});

test('app_page: chỉ owner sửa và phát hành thay đổi; Gateway gắn baseHash cho privacy/terms', async () => {
  const { ctx, staff, call } = await world();
  try {
    const d = await ctx.db();
    await seedLearnerContent(d);
    const ed = await staff('bien.tap', ['editor']);
    const rv = await staff('duyet.1', ['reviewer']);
    const owner1 = await staff('chu.app', ['owner']);
    const owner2 = await staff('chu.app.2', ['owner']);

    const privacyDoc = {
      vi: { title: 'Chính sách thử' },
      en: { title: 'Test policy' },
      baseHash: '0'.repeat(16),
    };
    const guideDoc = {
      vi: { title: 'Hướng dẫn thử', topicVideo: 'Gọi video\nChạm nút gọi.' },
      en: { title: 'Test guide', topicVideo: 'Video call\nTap the call button.' },
      baseHash: '0'.repeat(16),
    };

    const privacyHash = await hashOf(call, owner1, 'page-privacy');
    const guideHash = await hashOf(call, owner1, 'page-guide');
    assert.equal((await call(ed, 'PUT', '/items/page-privacy', { doc: privacyDoc, baseRev: 1, baseHash: privacyHash })).statusCode, 403);
    assert.equal((await call(rv, 'PUT', '/items/page-privacy', { doc: privacyDoc, baseRev: 1, baseHash: privacyHash })).statusCode, 403);

    const savedPrivacy = await call(owner1, 'PUT', '/items/page-privacy', { doc: privacyDoc, baseRev: 1, baseHash: privacyHash });
    assert.equal(savedPrivacy.statusCode, 200, savedPrivacy.body);
    assert.equal(savedPrivacy.json().current.doc.baseHash, appPageBaseHash(APP_PAGE_MESSAGES['page-privacy']));

    const savedGuide = await call(owner1, 'PUT', '/items/page-guide', { doc: guideDoc, baseRev: 1, baseHash: guideHash });
    assert.equal(savedGuide.statusCode, 200, savedGuide.body);
    assert.equal(savedGuide.json().current.doc.baseHash, undefined);

    assert.equal((await call(owner1, 'POST', '/items/page-privacy/submit', { baseHash: savedPrivacy.json().current.hash })).statusCode, 200);
    assert.equal((await call(rv, 'POST', '/items/page-privacy/approve', { baseHash: await hashOf(call, rv, 'page-privacy') })).statusCode, 200);
    assert.equal((await call(owner1, 'POST', '/items/page-guide/submit', { baseHash: savedGuide.json().current.hash })).statusCode, 200);
    assert.equal((await call(rv, 'POST', '/items/page-guide/approve', { baseHash: await hashOf(call, rv, 'page-guide') })).statusCode, 200);

    const preview1 = (await call(rv, 'GET', '/release/preview')).json();
    assert.equal(preview1.appPagesChanged, true);
    assert.equal((await call(rv, 'POST', '/release')).statusCode, 403);
    assert.equal((await d.select().from(schema.contentReleases)).length, 0);

    assert.equal((await call(owner1, 'POST', '/release')).statusCode, 200);
    const published = (await d.select().from(schema.contentReleases))[0].snapshot.appPages
      .find(({ id }) => id === 'page-guide');
    assert.deepEqual(published.vi, guideDoc.vi);
    assert.deepEqual(published.en, guideDoc.en);
    const preview2 = (await call(rv, 'GET', '/release/preview')).json();
    assert.equal(preview2.appPagesChanged, false);
    assert.equal((await call(rv, 'POST', '/release')).statusCode, 200);
  } finally { await ctx.close(); }
});

test('ngừng dùng mục gốc người học: gỡ khỏi app và Gateway sau phát hành, snapshot cũ vẫn hợp lệ', async () => {
  const { ctx, staff, call } = await world();
  try {
    const d = await ctx.db();
    await seedLearnerContent(d);
    const rv = await staff('duyet.1', ['reviewer']);
    const rv2 = await staff('duyet.2', ['reviewer']);
    const owner = await staff('chu.app', ['owner']);
    const learner = await registerUser(ctx, 'hoc.vien');

    // Duyệt 4 mục gốc trước khi phát hành bản 1.
    for (const id of ['sc1', 'c1', 'h1', 'd1']) {
      assert.equal((await call(rv, 'POST', `/items/${id}/submit`, { baseHash: await hashOf(call, rv, id) })).statusCode, 200);
      assert.equal((await call(rv2, 'POST', `/items/${id}/approve`, { baseHash: await hashOf(call, rv2, id) })).statusCode, 200);
    }
    const v1 = await call(owner, 'POST', '/release');
    assert.equal(v1.statusCode, 200, v1.body);
    assert.ok(getRoleplayScenarios().some((x) => x.id === 'sc1'));
    assert.ok(getCultureCards().some((x) => x.id === 'c1'));
    assert.ok(getHonorificPairs().some((x) => x.id === 'h1'));
    assert.ok(getDialectEntries().some((x) => x.id === 'd1'));

    for (const id of ['sc1', 'c1', 'h1', 'd1']) {
      const res = await call(rv, 'POST', `/items/${id}/deprecate`, { baseHash: await hashOf(call, rv, id) });
      assert.equal(res.statusCode, 200, res.body);
      assert.equal(res.json().removed, false);
      assert.equal(res.json().entry.deprecated, true);
    }

    // Mục gốc chưa từng có trong snapshot release (sc2) vẫn chỉ đánh dấu deprecated, không bị xóa hẳn.
    assert.equal((await call(rv, 'POST', '/items/sc2/submit', { baseHash: await hashOf(call, rv, 'sc2') })).statusCode, 200);
    assert.equal((await call(rv2, 'POST', '/items/sc2/approve', { baseHash: await hashOf(call, rv2, 'sc2') })).statusCode, 200);
    const depUnpublished = await call(rv, 'POST', '/items/sc2/deprecate', { baseHash: await hashOf(call, rv, 'sc2') });
    assert.equal(depUnpublished.statusCode, 200, depUnpublished.body);
    assert.equal(depUnpublished.json().removed, false);

    const v2 = await call(rv, 'POST', '/release');
    assert.equal(v2.statusCode, 200, v2.body);
    assert.equal(getRoleplayScenarios().some((x) => x.id === 'sc1'), false);
    assert.equal(getRoleplayScenarios().some((x) => x.id === 'sc2'), false);
    assert.equal(getCultureCards().some((x) => x.id === 'c1'), false);
    assert.equal(getHonorificPairs().some((x) => x.id === 'h1'), false);
    assert.equal(getDialectEntries().some((x) => x.id === 'd1'), false);

    const [rel2] = (await d.select().from(schema.contentReleases)).filter((r) => r.version === 2);
    assert.deepEqual(rel2.snapshot.deprecatedLearnerIds, {
      roleplayScenarios: ['sc1', 'sc2'],
      cultureCards: ['c1'],
      honorificPairs: ['h1'],
      dialectEntries: ['d1'],
    });

    const turn = await ctx.app.inject({
      method: 'POST', url: '/v1/chat/turn', headers: bearer(learner.appAccessToken),
      payload: { sessionId: '00000000-0000-4000-8000-000000000001', userText: 'xin chào', scenarioId: 'sc1' },
    });
    assert.equal(turn.statusCode, 404);
    assert.equal(turn.json().error, 'unknown_scenario');

    const ask = await ctx.app.inject({
      method: 'POST', url: '/v1/culture/ask', headers: bearer(learner.appAccessToken),
      payload: { question: 'khoanh tay chào hỏi', language: 'vi' },
    });
    assert.equal(ask.statusCode, 200, ask.body);
    assert.equal(ask.json().sources.includes('c1'), false);

    // Quay lại snapshot cũ không có deprecatedLearnerIds vẫn hợp lệ.
    const back = await call(owner, 'POST', '/releases/1/rollback');
    assert.equal(back.statusCode, 200, back.body);
    assert.equal(getRoleplayScenarios().length, ROLEPLAY_SCENARIOS.length);
    assert.equal(getCultureCards().length, CULTURE_CARDS.length);
    assert.equal(getHonorificPairs().length, HONORIFIC_PAIRS_20.length);
    assert.equal(getDialectEntries().length, DIALECT_DICTIONARY.length);
  } finally { await ctx.close(); }
});

test('GET /items không truyền kind trả đủ cả 5 loại nội dung người học', async () => {
  const { ctx, staff, call } = await world();
  try {
    await seedLearnerContent(await ctx.db());
    const ed = await staff('bien.tap', ['editor']);
    const seen = new Set();
    let offset = 0;
    let total = Infinity;
    while (offset < total) {
      const res = await call(ed, 'GET', `/items?limit=500&offset=${offset}`);
      assert.equal(res.statusCode, 200, res.body);
      const body = res.json();
      total = body.total;
      if (!body.items.length) break;
      for (const item of body.items) seen.add(item.kind);
      offset += body.items.length;
    }
    for (const kind of ['word', 'unit', 'roleplay_scenario', 'culture_card', 'honorific_pair', 'dialect_entry', 'app_page']) {
      assert.ok(seen.has(kind), `thiếu loại ${kind}`);
    }
  } finally { await ctx.close(); }
});

test('thao tác lỗi không để lại dòng nhật ký; nhật ký liệt kê được qua /audit (enum có content.*)', async () => {
  const { ctx, staff, call } = await world();
  try {
    const ed = await staff('bien.tap', ['editor']);
    const owner = await staff('chu.app', ['owner']);
    await call(ed, 'PUT', '/items/w1', { doc: { vi: 1 }, baseRev: 1, baseHash: await hashOf(call, ed, 'w1') });
    assert.equal((await audits(ctx, 'content.update')).length, 0);
    await call(ed, 'POST', '/items', { kind: 'word', doc: word() });
    const list = await ctx.app.inject({ method: 'GET', url: '/admin/v1/audit', headers: owner.h });
    assert.equal(list.statusCode, 200, list.body);
    assert.ok(list.json().items.some((i) => i.action === 'content.create'));
  } finally { await ctx.close(); }
});

test('chủ app tự duyệt được mục mình soạn, có nhật ký', async () => {
  const { ctx, staff, call } = await world();
  try {
    const owner = await staff('chu.app', ['owner']);
    const created = (await call(owner, 'POST', '/items', { kind: 'word', doc: word() })).json().current;
    const submitted = await call(owner, 'POST', `/items/${created.id}/submit`, { baseHash: created.hash });
    assert.equal(submitted.statusCode, 200, submitted.body);
    const approved = await call(owner, 'POST', `/items/${created.id}/approve`, { baseHash: submitted.json().current.hash });
    assert.equal(approved.statusCode, 200, approved.body);
    assert.equal(approved.json().current.status, 'approved');
    assert.equal((await audits(ctx, 'content.approve')).length, 1);
  } finally { await ctx.close(); }
});
