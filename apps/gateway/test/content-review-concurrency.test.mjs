import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { seedFromBundled } from '../dist/services/content/seed.js';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from './admin-helpers.mjs';
import { testDbProvider } from './helpers.mjs';

/**
 * Hai quản trị viên cùng xử lý một mục nội dung. Đúng một lượt thắng, lượt kia nhận 409, nhật ký chỉ ghi lượt thắng.
 * Postgres thật (TEST_DATABASE_URL, job gateway-postgres): giữ khóa hàng của mục cho tới khi CẢ HAI yêu cầu cùng chờ khóa rồi
 * mới thả, nên xen kẽ là tất định. PGlite có một kết nối nên chỉ kiểm được kết quả tuần tự.
 */
const PG = process.env.TEST_DATABASE_URL;
const blobDir = mkdtempSync(join(tmpdir(), 'content-review-race-'));
let ctx, editor, first, second;

before(async () => {
  ctx = await makeAdminApp({ BLOB_DIR: blobDir }, { dbp: testDbProvider() });
  await seedFromBundled(await ctx.db());
  const staff = async (name, role) => {
    const { userId } = await grant(ctx, name, role);
    return { userId, headers: bearer((await enrollFully(ctx, name)).accessToken) };
  };
  editor = await staff('bien.tap', 'editor');
  first = await staff('duyet.mot', 'reviewer');
  second = await staff('duyet.hai', 'reviewer');
});
after(async () => {
  await ctx?.close();
  rmSync(blobDir, { recursive: true, force: true });
});

const call = (who, method, path, payload) => ctx.app.inject({ method, url: '/admin/v1/content' + path, headers: who.headers, payload });
const hashOf = async (who, id) => (await call(who, 'GET', `/items/${id}`)).json().current.hash;
const rowsOf = async (id) => (await ctx.db()).select().from(schema.contentEntries).where(eq(schema.contentEntries.id, id));
const audited = async (id, actions) =>
  (await ctx.db()).select().from(schema.adminAuditLog)
    .where(and(eq(schema.adminAuditLog.targetId, id), inArray(schema.adminAuditLog.action, actions)));

async function inReview(vi) {
  const created = await call(editor, 'POST', '/items', { kind: 'word', doc: { vi, en: `${vi} (race)` } });
  assert.equal(created.statusCode, 200, created.body);
  const { id } = created.json().current;
  assert.equal((await call(editor, 'POST', `/items/${id}/submit`, { baseHash: created.json().current.hash })).statusCode, 200);
  return id;
}

async function race(id, ...requests) {
  if (!PG) return Promise.all(requests.map((run) => run()));
  const db = await ctx.db();
  let pending;
  await db.transaction(async (tx) => {
    await tx.select().from(schema.contentEntries).where(eq(schema.contentEntries.id, id)).for('update');
    pending = requests.map((run) => run());
    for (const deadline = Date.now() + 15_000; ; ) {
      // Hỏi bằng kết nối khác: trong một giao dịch, Postgres giữ nguyên ảnh chụp pg_stat_activity của lần hỏi đầu.
      const [{ n }] = await db.execute(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`);
      if (n >= requests.length) break;
      assert.ok(Date.now() < deadline, 'hai yêu cầu phải cùng chờ khóa của mục');
      await new Promise((r) => setTimeout(r, 20));
    }
  });
  return Promise.all(pending);
}

const codes = (results) => results.map((r) => r.statusCode).sort();

test(`[${PG ? 'Postgres' : 'PGlite'}] hai người cùng duyệt: một người thắng, người kia 409`, async () => {
  const id = await inReview('quả vải');
  const baseHash = await hashOf(first, id);
  const results = await race(id, () => call(first, 'POST', `/items/${id}/approve`, { baseHash }), () => call(second, 'POST', `/items/${id}/approve`, { baseHash }));
  assert.deepEqual(codes(results), [200, 409], results.map((r) => r.body).join('\n'));
  assert.equal(results.find((r) => r.statusCode === 409).json().error, 'bad_state');
  const [row] = await rowsOf(id);
  const winner = results[0].statusCode === 200 ? first : second;
  assert.equal(row.status, 'approved');
  assert.equal(row.reviewedBy, winner.userId);
  assert.deepEqual((await audited(id, ['content.approve'])).map((a) => a.actorUserId), [winner.userId]);
});

test(`[${PG ? 'Postgres' : 'PGlite'}] một người duyệt lúc người kia trả về: trạng thái cuối theo người thắng`, async () => {
  const id = await inReview('quả nhãn');
  const baseHash = await hashOf(first, id);
  const results = await race(id,
    () => call(first, 'POST', `/items/${id}/approve`, { baseHash }),
    () => call(second, 'POST', `/items/${id}/reject`, { baseHash, reason: 'thiếu dấu' }));
  assert.deepEqual(codes(results), [200, 409], results.map((r) => r.body).join('\n'));
  const approved = results[0].statusCode === 200;
  const [row] = await rowsOf(id);
  assert.equal(row.status, approved ? 'approved' : 'rejected');
  assert.equal(row.rejectReason, approved ? null : 'thiếu dấu');
  assert.deepEqual((await audited(id, ['content.approve', 'content.reject'])).map((a) => a.action), [approved ? 'content.approve' : 'content.reject']);
});

test(`[${PG ? 'Postgres' : 'PGlite'}] hai người cùng sửa một bản đã duyệt: chỉ một bản nháp mới, người kia 409 stale`, async () => {
  const id = await inReview('quả chôm chôm');
  assert.equal((await call(first, 'POST', `/items/${id}/approve`, { baseHash: await hashOf(first, id) })).statusCode, 200);
  const baseHash = await hashOf(first, id);
  const edit = (who, en) => () => call(who, 'PUT', `/items/${id}`, { doc: { vi: 'quả chôm chôm', en }, baseRev: 1, baseHash });
  const results = await race(id, edit(first, 'rambutan A'), edit(second, 'rambutan B'));
  assert.deepEqual(codes(results), [200, 409], results.map((r) => r.body).join('\n'));
  assert.equal(results.find((r) => r.statusCode === 409).json().error, 'stale');
  assert.deepEqual((await rowsOf(id)).map((r) => r.status).sort(), ['approved', 'draft']);
  assert.equal((await audited(id, ['content.update'])).length, 1);
});
