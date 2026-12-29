import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import postgres from 'postgres';
import { drizzle as drizzlePg } from 'drizzle-orm/postgres-js';
import { migrate as migratePg } from 'drizzle-orm/postgres-js/migrator';

/**
 * Migration 0027 (sự kiện chung cho mọi nhóm): nâng từ 0025 có dữ liệu cũ,
 * group_id cho phép NULL, rời nhóm khác chỉ thu sự kiện chung, rời đúng nhóm cũ thu cả hai.
 * Mặc định PGlite; đặt TEST_DATABASE_URL để chạy trên Postgres thật (mỗi ca tự tạo/xóa DB riêng).
 */
const MIGRATIONS = fileURLToPath(new URL('../drizzle', import.meta.url));
const LAST_RELEASED = 25; // 0025_tach_tai_khoan_quan_tri — bản trước 0027
const PG_URL = process.env.TEST_DATABASE_URL;
const GRANT_OLD = 'a'.repeat(64);
const GRANT_NEW = 'b'.repeat(64);

async function openDb() {
  if (!PG_URL) {
    const client = new PGlite('memory://');
    const db = drizzlePglite(client);
    return {
      query: (sql, params) => client.query(sql, params),
      migrate: (folder) => migratePglite(db, { migrationsFolder: folder }),
      close: () => client.close()
    };
  }
  const name = `t27_${randomBytes(6).toString('hex')}`;
  const admin = postgres(PG_URL, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${name}`);
  const url = new URL(PG_URL);
  url.pathname = `/${name}`;
  const conn = postgres(url.toString(), { max: 1, onnotice: () => {} });
  const db = drizzlePg(conn);
  return {
    query: async (sql, params) => ({ rows: await conn.unsafe(sql, params ?? []) }),
    migrate: (folder) => migratePg(db, { migrationsFolder: folder }),
    close: async () => {
      await conn.end();
      await admin.unsafe(`drop database ${name} with (force)`);
      await admin.end();
    }
  };
}

/** Bản sao thư mục migration chỉ tới 0025 (DB production trước thay đổi) */
function releasedFolder(limit = LAST_RELEASED) {
  const dir = mkdtempSync(join(tmpdir(), 'mig-0025-'));
  mkdirSync(join(dir, 'meta'));
  const journal = JSON.parse(readFileSync(join(MIGRATIONS, 'meta', '_journal.json'), 'utf8'));
  journal.entries = journal.entries.filter((e) => e.idx <= limit);
  for (const e of journal.entries) copyFileSync(join(MIGRATIONS, `${e.tag}.sql`), join(dir, `${e.tag}.sql`));
  writeFileSync(join(dir, 'meta', '_journal.json'), JSON.stringify(journal));
  return dir;
}

/** Mỗi ca một DB riêng ở 0025; xong luôn đóng DB và xóa thư mục tạm. */
async function withDb25(fn) {
  const old = releasedFolder();
  const db = await openDb();
  try {
    await db.migrate(old);
    await fn(db);
  } finally {
    await db.close();
    rmSync(old, { recursive: true, force: true });
  }
}

async function newUser(db) {
  return (await db.query('insert into users default values returning id')).rows[0].id;
}

/** Dữ liệu cũ hợp lệ ở 0025: nhóm 2 thành viên, sự kiện đã phát hành, entry, sharing có grant. */
async function seedOld(db) {
  const a = await newUser(db);
  const b = await newUser(db);
  const group = (await db.query(
    `insert into conversations (kind, title) values ('group', 'Nhóm cũ') returning id`
  )).rows[0].id;
  await db.query(
    `insert into conversation_members (conversation_id, user_id, role, joined_at)
     values ($1, $2, 'owner', now() - interval '1 hour'), ($1, $3, 'member', now() - interval '1 hour')`,
    [group, a, b]
  );
  const event = (await db.query(
    `insert into private_events
       (group_id, title, state, version, questions, starts_at, ends_at, published_at, published_seq, expires_at)
     values ($1, 'Sự kiện cũ', 'published', 1, '[]'::jsonb,
       now(), now() + interval '1 hour', now(), 1, now() + interval '25 hours')
     returning id`,
    [group]
  )).rows[0].id;
  await db.query(
    `insert into private_event_entries (event_id, user_id, score) values ($1, $2, 4)`,
    [event, a]
  );
  await db.query(
    `insert into private_event_sharing (event_id, user_id, chibi, "grant") values ($1, $2, 'hat', $3)`,
    [event, a, GRANT_OLD]
  );
  return { a, b, group, event };
}

/** Sự kiện mới dùng chung: group_id NULL, published_seq = 0, cùng người có entry + sharing. */
async function seedNew(db, userId) {
  const row = (await db.query(
    `insert into private_events
       (group_id, title, state, version, questions, starts_at, ends_at, published_at, published_seq, expires_at)
     values (NULL, 'Sự kiện chung', 'published', 1, '[]'::jsonb,
       now(), now() + interval '1 hour', now(), 0, now() + interval '25 hours')
     returning id, group_id, published_seq`
  )).rows[0];
  assert.equal(row.group_id, null);
  assert.equal(Number(row.published_seq), 0);
  await db.query(
    `insert into private_event_entries (event_id, user_id, score) values ($1, $2, 3)`,
    [row.id, userId]
  );
  await db.query(
    `insert into private_event_sharing (event_id, user_id, chibi, "grant") values ($1, $2, 'pony', $3)`,
    [row.id, userId, GRANT_NEW]
  );
  return row.id;
}

async function snapshot(db) {
  return JSON.stringify({
    events: (await db.query(
      'select id, group_id, title, state, created_by, version, questions, starts_at, ends_at, published_at, published_seq, expires_at from private_events order by id'
    )).rows,
    entries: (await db.query('select * from private_event_entries order by event_id, user_id')).rows,
    sharing: (await db.query('select * from private_event_sharing order by event_id, user_id')).rows
  });
}

async function share(db, eventId, userId) {
  return (await db.query(
    `select revision, chibi, "grant" from private_event_sharing where event_id = $1 and user_id = $2`,
    [eventId, userId]
  )).rows[0];
}

async function nullable(db) {
  return (await db.query(
    `select is_nullable from information_schema.columns
     where table_schema = 'public' and table_name = 'private_events' and column_name = 'group_id'`
  )).rows[0].is_nullable;
}

async function leave(db, conversationId, userId) {
  await db.query(
    'update conversation_members set left_at = now() where conversation_id = $1 and user_id = $2',
    [conversationId, userId]
  );
}

test('Migration 0027: nâng từ 0025 giữ nguyên dữ liệu cũ, group_id cho phép NULL, chạy lại an toàn', async () => {
  await withDb25(async (db) => {
    const ids = await seedOld(db);
    const before = await snapshot(db);
    assert.equal(await nullable(db), 'NO');
    const oldShare = await share(db, ids.event, ids.a);
    assert.equal(oldShare.chibi, 'hat');
    assert.match(oldShare.grant, /^[0-9a-f]{64}$/);

    await db.migrate(MIGRATIONS);
    assert.equal(await nullable(db), 'YES');
    assert.equal(await snapshot(db), before);
    const ev = (await db.query(
      'select group_id, cancelled_at, cancelled_reason from private_events where id = $1', [ids.event]
    )).rows[0];
    assert.equal(ev.group_id, ids.group);
    assert.equal(ev.cancelled_at, null);
    assert.equal(ev.cancelled_reason, null);

    // chạy lại migration không đổi dữ liệu
    await db.migrate(MIGRATIONS);
    assert.equal(await nullable(db), 'YES');
    assert.equal(await snapshot(db), before);
  });
});

test('Migration 0027: rời nhóm khác chỉ thu sự kiện chung, giữ quyền sự kiện cũ của nhóm đó', async () => {
  await withDb25(async (db) => {
    const ids = await seedOld(db);
    await db.migrate(MIGRATIONS);
    const blank = await seedNew(db, ids.a);
    const other = (await db.query(
      `insert into conversations (kind, title) values ('group', 'Nhóm khác') returning id`
    )).rows[0].id;
    await db.query(
      `insert into conversation_members (conversation_id, user_id, role) values ($1, $2, 'owner')`,
      [other, ids.a]
    );

    const oldBefore = await share(db, ids.event, ids.a);
    const blankBefore = await share(db, blank, ids.a);
    assert.equal(oldBefore.chibi, 'hat');
    assert.equal(blankBefore.chibi, 'pony');

    await leave(db, other, ids.a);

    // sự kiện cũ giữ nguyên cả dòng
    assert.deepEqual(await share(db, ids.event, ids.a), oldBefore);
    // sự kiện chung bị thu quyền
    const revoked = await share(db, blank, ids.a);
    assert.deepEqual([revoked.chibi, revoked.grant], [null, null]);
    assert.notEqual(revoked.revision, blankBefore.revision);
  });
});

test('Migration 0027: rời đúng nhóm cũ thu quyền cả sự kiện cũ lẫn sự kiện chung', async () => {
  await withDb25(async (db) => {
    const ids = await seedOld(db);
    await db.migrate(MIGRATIONS);
    const blank = await seedNew(db, ids.a);

    const oldBefore = await share(db, ids.event, ids.a);
    const blankBefore = await share(db, blank, ids.a);
    await leave(db, ids.group, ids.a);

    for (const [eventId, prior] of [[ids.event, oldBefore], [blank, blankBefore]]) {
      const r = await share(db, eventId, ids.a);
      assert.deepEqual([r.chibi, r.grant], [null, null], eventId);
      assert.notEqual(r.revision, prior.revision);
    }
    // sự kiện và điểm vẫn còn, chỉ thu quyền chia sẻ
    assert.equal((await db.query(
      'select score from private_event_entries where event_id = $1 and user_id = $2',
      [ids.event, ids.a]
    )).rows[0].score, 4);
  });
});
