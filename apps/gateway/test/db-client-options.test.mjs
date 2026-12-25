import test from 'node:test';
import assert from 'node:assert/strict';
import { eq, sql } from 'drizzle-orm';
import { PG_CLIENT_OPTIONS, schema, withPreparedStatements } from '../dist/db/client.js';
import { testDbProvider } from './helpers.mjs';

/** Kế hoạch Azure Task 1: kết nối Postgres rảnh phải tự đóng để Neon được ngủ */
test('PG_CLIENT_OPTIONS: pool 10 kết nối, đóng kết nối rảnh sau 60 giây', () => {
  assert.equal(PG_CLIENT_OPTIONS.max, 10);
  assert.equal(PG_CLIENT_OPTIONS.idle_timeout, 60);
  assert.equal(typeof PG_CLIENT_OPTIONS.onnotice, 'function');
});

/**
 * S1.3 — drizzle gọi client.unsafe(), mặc định KHÔNG giữ câu lệnh đã chuẩn bị: mỗi câu có tham số mất hai lượt đi về
 * (~70 ms mỗi lượt tới Neon Singapore) và không gửi nối đuôi nhau được.
 */
test('withPreparedStatements: câu có tham số được giữ lại, kể cả trong giao dịch và savepoint; câu không tham số để nguyên', async () => {
  const calls = [];
  const fake = (name) => ({
    unsafe: (q, args, options) => calls.push([name, q, options]),
    begin: async (...a) => a.at(-1)(fake('begin')),
    savepoint: async (...a) => a.at(-1)(fake('savepoint'))
  });
  const client = withPreparedStatements(fake('pool'));
  client.unsafe('select $1', [1]);
  client.unsafe('select 1', []);
  client.unsafe('select 1');
  client.unsafe('select $1', [1], { prepare: false });
  await client.begin('isolation level serializable', async (tx) => {
    tx.unsafe('a $1', [1]);
    await tx.savepoint(async (sp) => sp.unsafe('b $1', [1]));
  });
  assert.deepEqual(calls, [
    ['pool', 'select $1', { prepare: true }],
    ['pool', 'select 1', undefined],
    ['pool', 'select 1', undefined],
    ['pool', 'select $1', { prepare: false }],
    ['begin', 'a $1', { prepare: true }],
    ['savepoint', 'b $1', { prepare: true }]
  ]);
});

test('withPreparedStatements force: ghi đè prepare:false mà drizzle tự truyền, kể cả trong giao dịch', async () => {
  const calls = [];
  const fake = () => ({ unsafe: (q, args, options) => calls.push([q, options]), begin: async (fn) => fn(fake()) });
  const client = withPreparedStatements(fake(), { force: true });
  client.unsafe('select $1', [1], { prepare: false });
  client.unsafe('select 1', [], { prepare: false });
  await client.begin(async (tx) => tx.unsafe('a $1', [1], { prepare: false }));
  assert.deepEqual(calls, [
    ['select $1', { prepare: true }],
    ['select 1', { prepare: false }],
    ['a $1', { prepare: true }]
  ]);
});

test('Postgres thật: câu drizzle chạy lại dùng câu lệnh đã chuẩn bị', { skip: !process.env.TEST_DATABASE_URL && 'cần TEST_DATABASE_URL' }, async () => {
  const dbp = testDbProvider();
  try {
    const db = await dbp.get();
    const names = await db.transaction(async (tx) => {
      for (let i = 0; i < 3; i++) await tx.select().from(schema.users).where(eq(schema.users.id, '00000000-0000-4000-8000-00000000000' + i));
      return tx.execute(sql`select name from pg_prepared_statements where statement like 'select%from "users"%'`);
    });
    assert.equal(names.length, 1);
  } finally {
    await dbp.close();
  }
});
