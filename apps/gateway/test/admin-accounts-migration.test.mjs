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
 * Migration 0025 (spec 2026-12-21 tách tài khoản quản trị): từ DB đang ở 0024 có nhân sự là tài khoản học.
 * - nhân sự còn vai trò + có mật khẩu => sang `admin_accounts` GIỮ id, tên, băm mật khẩu, email đã xác minh;
 * - nhân sự đã bị thu hết vai trò / có vai trò mà không có mật khẩu => dữ liệu quản trị còn sót bị xóa (không làm vỡ khóa ngoại mới);
 * - cột "người làm" không phải nhân sự => NULL; phiên quản trị cũ bị thu hồi; không đụng tài khoản học.
 * Mặc định PGlite; đặt TEST_DATABASE_URL để chạy trên Postgres thật (mỗi test một DATABASE riêng rồi xóa).
 */
const MIGRATIONS = fileURLToPath(new URL('../drizzle', import.meta.url));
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
  const name = `t25_${randomBytes(6).toString('hex')}`;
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

function releasedFolder(limit) {
  const dir = mkdtempSync(join(tmpdir(), `mig-${limit}-`));
  mkdirSync(join(dir, 'meta'));
  const journal = JSON.parse(readFileSync(join(MIGRATIONS, 'meta', '_journal.json'), 'utf8'));
  journal.entries = journal.entries.filter((e) => e.idx <= limit);
  for (const e of journal.entries) copyFileSync(join(MIGRATIONS, `${e.tag}.sql`), join(dir, `${e.tag}.sql`));
  writeFileSync(join(dir, 'meta', '_journal.json'), JSON.stringify(journal));
  return dir;
}

const count = async (db, from, params) => Number((await db.query(`select count(*)::int as n from ${from}`, params)).rows[0].n);
const one = async (db, sql, params) => (await db.query(sql, params)).rows[0];
const CTX = JSON.stringify({ appVersion: '1.0.0', build: 'abc', platform: 'web', osVersion: 'x', locale: 'vi', route: '/', recentRoutes: [] });

async function learner(db, username, { password = true, email } = {}) {
  const id = (await one(db, `insert into users default values returning id`)).id;
  if (username) await db.query(`insert into identities (user_id, provider, subject) values ($1, 'password', $2)`, [id, username]);
  if (password) await db.query(`insert into password_credentials (user_id, password_hash) values ($1, $2)`, [id, `$argon2id$gia-${username}`]);
  if (email) await db.query(`insert into identities (user_id, provider, subject, email_verified) values ($1, 'email', $2, true)`, [id, email]);
  return id;
}

test('Migration 0025: chuyển nhân sự sang admin_accounts giữ id; dọn dữ liệu sót; cột người làm đúng; phiên cũ thu hồi', async () => {
  const old = releasedFolder(24);
  const db = await openDb();
  try {
    await db.migrate(old);
    assert.equal(await count(db, `information_schema.tables where table_name = 'admin_accounts'`), 0, 'DB giả lập phải ở bản 0024');
    const owner = await learner(db, 'chu.app', { email: 'chu@example.com' });
    const revoked = await learner(db, 'cu.nhan.vien');
    const noPassword = await learner(db, null, { password: false });
    const plain = await learner(db, 'hoc.sinh');

    await db.query(`insert into staff_roles (user_id, role) values ($1, 'owner'), ($1, 'editor')`, [owner]);
    await db.query(`insert into staff_roles (user_id, role, granted_by) values ($1, 'support', $2)`, [noPassword, owner]);
    await db.query(`insert into staff_totp (user_id, secret_enc) values ($1, $2), ($3, $2)`, [owner, Buffer.from('bi-mat'), revoked]);
    await db.query(`insert into staff_invites (user_id, code_hash, expires_at) values ($1, 'h', now() + interval '1 day')`, [revoked]);
    await db.query(`insert into admin_sessions (user_id, refresh_hash, mfa_at, expires_at) values ($1, 'rh-chu', now(), now() + interval '1 hour'), ($2, 'rh-cu', now(), now() + interval '1 hour')`, [owner, revoked]);
    const fb = (await one(db, `insert into feedback_reports (user_id, kind, body, context) values ($1, 'bug', 'Nội dung góp ý đủ dài', '${CTX}'::jsonb) returning id`, [plain])).id;
    await db.query(`insert into feedback_events (feedback_id, actor_user_id, message) values ($1, $2, 'đã nhận'), ($1, $3, 'lạ')`, [fb, owner, plain]);
    await db.query(`insert into chat_restrictions (user_id, reason, created_by) values ($1, 'thử', $2)`, [plain, owner]);
    await db.query(`insert into admin_audit_log (actor_user_id, actor_kind, action, target_type) values ($1, 'user', 'auth.login', 'user')`, [owner]);
    const usersBefore = await count(db, 'users');

    await db.migrate(MIGRATIONS);

    // Chỉ người còn vai trò + có mật khẩu được chuyển, giữ id/tên/băm/email
    const accounts = (await db.query(`select id, username, password_hash, email, disabled_at from admin_accounts`)).rows;
    assert.equal(accounts.length, 1);
    assert.equal(accounts[0].id, owner);
    assert.equal(accounts[0].username, 'chu.app');
    assert.equal(accounts[0].password_hash, '$argon2id$gia-chu.app');
    assert.equal(accounts[0].email, 'chu@example.com');
    assert.equal(accounts[0].disabled_at, null);
    // Vai trò/TOTP/mã mời/phiên chỉ còn của tài khoản đã chuyển; phiên cũ bị thu hồi
    assert.deepEqual((await db.query(`select admin_id, role from staff_roles`)).rows.map((r) => r.admin_id + ':' + r.role).sort(), [owner + ':editor', owner + ':owner']);
    assert.deepEqual((await db.query(`select admin_id from staff_totp`)).rows.map((r) => r.admin_id), [owner]);
    assert.equal(await count(db, 'staff_invites'), 0);
    assert.equal(await count(db, 'admin_sessions'), 1);
    assert.notEqual((await one(db, `select revoked_at from admin_sessions`)).revoked_at, null);
    // Cột "người làm": nhân sự giữ, người không phải nhân sự => NULL; nhật ký giữ nguyên
    assert.equal((await one(db, `select actor_user_id from feedback_events where message = 'đã nhận'`)).actor_user_id, owner);
    assert.equal((await one(db, `select actor_user_id from feedback_events where message = 'lạ'`)).actor_user_id, null);
    assert.equal((await one(db, `select created_by from chat_restrictions`)).created_by, owner);
    assert.equal((await one(db, `select actor_user_id from admin_audit_log`)).actor_user_id, owner);
    // Tài khoản học không bị đụng
    assert.equal(await count(db, 'users'), usersBefore);
    assert.equal(await count(db, `identities where provider = 'password'`), 3);
    // Khóa ngoại mới: id học không gắn được vào bảng quản trị; xóa tài khoản HỌC cùng id không xóa tài khoản quản trị
    await assert.rejects(db.query(`insert into staff_roles (admin_id, role) values ($1, 'owner')`, [plain]), /foreign key/i);
    await db.query(`delete from users where id = $1`, [owner]);
    assert.equal(await count(db, 'admin_accounts'), 1);
    assert.equal(await count(db, 'staff_roles'), 2);
    // Tên quản trị: chữ thường, 3–24 ký tự, không trùng
    await assert.rejects(db.query(`insert into admin_accounts (username, password_hash) values ('Hoa.Hong', 'h')`), /check/i);
    await assert.rejects(db.query(`insert into admin_accounts (username, password_hash) values ('chu.app', 'h')`), /duplicate|unique/i);
    // Trigger chia sẻ sự kiện đã gỡ: cấp vai trò không còn chạm hàm cũ đọc NEW.user_id
    const fresh = (await one(db, `insert into admin_accounts (username, password_hash) values ('nhan.vien.moi', 'h') returning id`)).id;
    await db.query(`insert into staff_roles (admin_id, role) values ($1, 'support')`, [fresh]);
    // Chạy lại không làm gì
    await db.migrate(MIGRATIONS);
    assert.equal(await count(db, 'admin_accounts'), 2);
  } finally {
    await db.close();
    rmSync(old, { recursive: true, force: true });
  }
});

test('Migration 0025 trên DB chưa có nhân sự nào: tạo bảng trống, không đổi tài khoản học', async () => {
  const old = releasedFolder(24);
  const db = await openDb();
  try {
    await db.migrate(old);
    await learner(db, 'hoc.sinh');
    await db.migrate(MIGRATIONS);
    assert.equal(await count(db, 'admin_accounts'), 0);
    assert.equal(await count(db, 'users'), 1);
    const idx = (await db.query(`select indexname from pg_indexes where schemaname = 'public' and tablename in ('admin_sessions', 'private_event_previews')`)).rows.map((r) => r.indexname);
    assert.ok(idx.includes('admin_sessions_admin_idx') && idx.includes('private_event_previews_admin_idx'), idx.join(','));
  } finally {
    await db.close();
    rmSync(old, { recursive: true, force: true });
  }
});
