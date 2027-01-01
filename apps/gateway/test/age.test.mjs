import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { eq, sql } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { boot, member } from './social-helpers.mjs';

/** Tương thích bản app cũ và bảo vệ dữ liệu đầu vào. */
const logs = [];
const sink = new Writable({
  write(chunk, _enc, cb) {
    logs.push(chunk.toString());
    cb();
  }
});
let ctx;
let Y; // năm của đồng hồ giả
before(async () => {
  ctx = await boot({}, { logger: { level: 'trace', stream: sink } });
  Y = ctx.clock.now.getUTCFullYear();
});
after(() => ctx.close());

const declare = (u, birthYear) => ctx.call(u, 'PUT', '/v1/me/age', { birthYear });
const flag = async (u) => {
  const [r] = await (await ctx.db()).select({ a: schema.users.isAdult, at: schema.users.ageDeclaredAt }).from(schema.users).where(eq(schema.users.id, u.userId));
  return r;
};
const fresh = (name) => member(ctx, name, { age: false, handle: null });

test('PUT cũ trả đúng schema và giữ nguyên bản ghi cho cả ba giá trị cờ tuổi', async () => {
  const db = await ctx.db();
  for (const isAdult of [null, false, true]) {
    const u = await fresh('Lan');
    const where = eq(schema.users.id, u.userId);
    await db.update(schema.users).set({ isAdult, ageDeclaredAt: isAdult === null ? null : new Date() }).where(where);
    const snapshot = await db.select().from(schema.users).where(where);
    const r = await declare(u, Y - 10);
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.json(), { isAdult: true, lockedUntil: null });
    assert.deepEqual(await db.select().from(schema.users).where(where), snapshot);
  }
});

test('Đầu vào xấu: 1899, năm tương lai, chuỗi, thiếu, trường lạ → 400 và thân lỗi KHÔNG phản chiếu giá trị', async () => {
  const u = await fresh('Vân');
  const futureYear = new Date().getUTCFullYear() + 1;
  const reflected = new RegExp(`1899|1985|${futureYear}`);
  for (const body of [{ birthYear: 1899 }, { birthYear: futureYear }, { birthYear: '1985' }, { birthYear: 1985.5 }, {}, { birthYear: 1985, extra: 1 }, { birthYear: null }]) {
    const r = await ctx.call(u, 'PUT', '/v1/me/age', body);
    assert.equal(r.statusCode, 400, JSON.stringify(body));
    assert.doesNotMatch(r.body, reflected);
  }
  assert.equal((await flag(u)).a, null, 'không đổi cờ');
  assert.equal((await ctx.app.inject({ method: 'PUT', url: '/v1/me/age', payload: { birthYear: 1990 } })).statusCode, 401);
});

test('Quét DB, audit_events và log: năm sinh đã khai không xuất hiện ở bất kỳ đâu', async () => {
  const u = await fresh('Quang');
  logs.length = 0;
  const r = await declare(u, 1963);
  assert.equal(r.statusCode, 200);
  // lỗi 400 cũng không được log giá trị
  await declare(u, 1899);
  await ctx.app.audit.flush();

  const d = await ctx.db();
  const re = '(^|[^0-9a-f-])1963([^0-9a-f-]|$)'; // không khớp nhầm vào đoạn uuid/băm hex (kể cả '-1963-' giữa uuid)
  const rowsOf = (r) => (Array.isArray(r) ? r : r.rows); // postgres-js trả mảng, PGlite trả { rows }
  const tables = rowsOf(await d.execute(sql`select table_name from information_schema.tables where table_schema = 'public'`)).map((x) => x.table_name);
  assert.ok(tables.includes('audit_events') && tables.includes('users'));
  for (const t of tables) {
    const hit = await d.execute(sql.raw(`select count(*)::int as n from "${t}" x where x::text ~ '${re}'`));
    assert.equal(rowsOf(hit)[0].n, 0, `bảng ${t} chứa năm sinh`);
  }
  const events = await d.select().from(schema.auditEvents).where(eq(schema.auditEvents.userId, u.userId));
  assert.equal(events.filter((e) => e.type === 'age.declared').length, 0);
});

test('Log Fastify không chứa năm sinh (logger bật mức trace)', async () => {
  assert.ok(logs.length > 0, 'logger có ghi (kiểm chứng test không rỗng)');
  const joined = logs.join('\n');
  assert.doesNotMatch(joined, /(^|[^0-9a-f-])1963([^0-9a-f-]|$)/);
  assert.doesNotMatch(joined, /birthYear/);
});
