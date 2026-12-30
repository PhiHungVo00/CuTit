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
 * Migration quản trị soạn bài (kho nội dung, phát hành, âm thanh, việc nền; 0023 gỡ trạm): bảng mới + cột thêm, chỉ mục/ràng buộc có thật, ON DELETE đúng từng bảng,
 * chạy từ DB trống VÀ từ DB đang ở 0011 có dữ liệu. Mặc định PGlite; đặt TEST_DATABASE_URL để chạy trên Postgres thật
 * (mỗi test tự tạo một DATABASE riêng rồi xóa) — xem feedback-schema-migration.test.mjs.
 */
const MIGRATIONS = fileURLToPath(new URL('../drizzle', import.meta.url));
const LAST_RELEASED = 12; // 0012_ban_be — bản trước quản trị soạn bài
const PG_URL = process.env.TEST_DATABASE_URL;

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
  const name = `tc_${randomBytes(6).toString('hex')}`;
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


function releasedFolder(last = LAST_RELEASED) {
  const dir = mkdtempSync(join(tmpdir(), 'content-migration-'));
  mkdirSync(join(dir, 'meta'));
  const journal = JSON.parse(readFileSync(join(MIGRATIONS, 'meta', '_journal.json'), 'utf8'));
  journal.entries = journal.entries.filter((e) => e.idx <= last);
  for (const e of journal.entries) copyFileSync(join(MIGRATIONS, `${e.tag}.sql`), join(dir, `${e.tag}.sql`));
  writeFileSync(join(dir, 'meta', '_journal.json'), JSON.stringify(journal));
  return dir;
}

const exists = async (db, t) => (await db.query(`select to_regclass('public.${t}') as t`)).rows[0].t !== null;
const NEW_TABLES = ['content_entries', 'content_id_seq', 'content_releases', 'content_audio', 'content_jobs'];

test('DB trống: migration mới giữ hàng chờ nhập và bỏ bảng trạm', async (t) => {
  const db = await openDb();
  t.after(() => db.close());
  await db.migrate(MIGRATIONS);
  assert.equal(await exists(db, 'tts_stations'), false);
  assert.equal(await exists(db, 'content_jobs'), true);
});

test('nâng từ 0022: giữ dữ liệu, đánh dấu việc TTS còn dang dở là thất bại', async (t) => {
  const old = releasedFolder(22);
  const db = await openDb();
  t.after(async () => {
    await db.close();
    rmSync(old, { recursive: true, force: true });
  });
  await db.migrate(old);
  const [user] = (await db.query('insert into users default values returning id')).rows;
  const [station] = (await db.query(
    "insert into tts_stations (name, token_hash, created_by) values ('test', 'fixture', $1) returning id", [user.id]
  )).rows;
  const [queued] = (await db.query(
    "insert into content_jobs (kind, status, payload, created_by) values ('tts', 'queued', '{\"texts\":[\"cá\"]}', $1) returning *", [user.id]
  )).rows;
  const [running] = (await db.query(
    "insert into content_jobs (kind, status, payload, result, locked_by, locked_until) values ('tts', 'running', '{}', '{\"partial\":true}', $1, now()) returning *", [station.id]
  )).rows;
  const untouched = (await db.query(
    "insert into content_jobs (kind, status, payload, result, locked_by, locked_until) values ('import', 'running', '{}', null, 'import-worker', now()), ('tts', 'ready', '{}', '{\"done\":true}', null, null), ('tts', 'failed', '{}', null, null, null) returning *"
  )).rows;
  await db.query("insert into content_audio (text, dialect, blob_key, sha256, status, origin) values ('cá', 'north', 'k', 'h', 'approved', 'worker')");
  const audio = (await db.query('select * from content_audio')).rows;

  await db.migrate(MIGRATIONS);
  await db.migrate(MIGRATIONS);
  assert.equal(await exists(db, 'tts_stations'), false);
  assert.deepEqual([...(await db.query('select id from users')).rows], [user]);
  assert.deepEqual((await db.query('select * from content_audio')).rows, audio);
  const rows = (await db.query('select * from content_jobs')).rows;
  assert.equal(rows.length, 5);
  for (const row of untouched) assert.deepEqual(rows.find(({ id }) => id === row.id), row);
  for (const row of [queued, running]) {
    const actual = rows.find(({ id }) => id === row.id);
    assert.deepEqual(actual, {
      ...row, status: 'failed', error: 'tts_station_removed',
      // 0025: created_by trỏ tài khoản quản trị riêng; người tạo là tài khoản học (không phải nhân sự) => NULL
      created_by: null,
      locked_by: null, locked_until: null, updated_at: actual.updated_at
    });
  }
});

const entry = (db, id, rev, status, kind = 'word') =>
  db.query(
    `insert into content_entries (id, kind, rev, status, origin, doc) values ($1, $2, $3, $4, 'seed', '{}'::jsonb)`,
    [id, kind, rev, status]
  );

test('nâng từ 0012 có dữ liệu: tạo đủ bảng mới, dữ liệu cũ nguyên vẹn, chạy lại không vỡ', async () => {
  const old = releasedFolder();
  const db = await openDb();
  try {
    await db.migrate(old);
    for (const t of NEW_TABLES) assert.equal(await exists(db, t), false);
    await db.query(`insert into users default values`);
    await db.migrate(MIGRATIONS);
    for (const t of NEW_TABLES) assert.equal(await exists(db, t), true, `thiếu bảng ${t}`);
    assert.equal((await db.query(`select count(*)::int n from users`)).rows[0].n, 1);
    await db.migrate(MIGRATIONS);
  } finally {
    await db.close();
    rmSync(old, { recursive: true, force: true });
  }
});

test('content_entries: hai bản approved cùng mã bị từ chối; hai bản đang sửa cùng mã bị từ chối', async () => {
  const db = await openDb();
  try {
    await db.migrate(MIGRATIONS);
    await entry(db, 'w1', 1, 'approved');
    await assert.rejects(entry(db, 'w1', 2, 'approved'), /unique|duplicate/i);
    await entry(db, 'w1', 2, 'draft');
    await assert.rejects(entry(db, 'w1', 3, 'in_review'), /unique|duplicate/i);
    // bản cũ đã bị thay thế thì không giới hạn
    await entry(db, 'w1', 3, 'superseded');
    await entry(db, 'w1', 4, 'superseded');
    // khóa chính (id, rev)
    await assert.rejects(entry(db, 'w1', 1, 'superseded'), /unique|duplicate/i);
  } finally {
    await db.close();
  }
});

test('ràng buộc CHECK: trạng thái, loại, nguồn, rev', async () => {
  const db = await openDb();
  try {
    await db.migrate(MIGRATIONS);
    await assert.rejects(entry(db, 'a', 1, 'lung_tung'), /check|violates/i);
    await assert.rejects(entry(db, 'a', 1, 'draft', 'khong_co'), /check|violates/i);
    await assert.rejects(entry(db, 'a', 0, 'draft'), /check|violates/i);
    await assert.rejects(
      db.query(`insert into content_entries (id, kind, rev, status, origin, doc) values ('b', 'word', 1, 'draft', 'zzz', '{}')`),
      /check|violates/i
    );
    await entry(db, 'course-ok', 1, 'draft', 'course');
  } finally {
    await db.close();
  }
});

test('content_audio: một bản approved cho mỗi (text, dialect); content_jobs và content_releases ràng buộc', async () => {
  const db = await openDb();
  try {
    await db.migrate(MIGRATIONS);
    const ins = (status, dialect = 'north') =>
      db.query(
        `insert into content_audio (text, dialect, blob_key, sha256, status, origin) values ('xin chào', $1, 'k', 'h', $2, 'seed')`,
        [dialect, status]
      );
    await ins('approved');
    await assert.rejects(ins('approved'), /unique|duplicate/i);
    await ins('approved', 'south');
    await ins('draft');
    await assert.rejects(ins('approved', 'mars'), /check|violates/i);

    await assert.rejects(
      db.query(`insert into content_jobs (kind, status, payload) values ('import', 'xyz', '{}')`),
      /check|violates/i
    );
    await db.query(`insert into content_jobs (kind, status, payload) values ('import', 'queued', '{}')`);
    await assert.rejects(
      db.query(`insert into content_jobs (kind, status, payload) values ('tts', 'queued', '{}')`),
      /content_jobs_tts_inactive_ck/
    );

    await db.query(`insert into content_releases (version, manifest, snapshot) values (1, '{}', '{}')`);
    await assert.rejects(db.query(`insert into content_releases (version, manifest, snapshot) values (1, '{}', '{}')`), /unique|duplicate/i);
    assert.deepEqual((await db.query(`select audio_map from content_releases`)).rows[0].audio_map, {});
  } finally {
    await db.close();
  }
});

test('xóa tài khoản quản trị chỉ gỡ liên kết (set null), không xóa nội dung', async () => {
  const db = await openDb();
  try {
    await db.migrate(MIGRATIONS);
    // Từ 0025 người soạn là tài khoản quản trị riêng (admin_accounts), không phải users
    const u = (await db.query(`insert into admin_accounts (username, password_hash) values ('bien.tap', 'h') returning id`)).rows[0].id;
    await db.query(
      `insert into content_entries (id, kind, rev, status, origin, doc, edited_by) values ('w1','word',1,'draft','manual','{}',$1)`,
      [u]
    );
    await db.query(`delete from admin_accounts where id = $1`, [u]);
    const r = (await db.query(`select edited_by from content_entries`)).rows;
    assert.equal(r.length, 1);
    assert.equal(r[0].edited_by, null);
  } finally {
    await db.close();
  }
});
