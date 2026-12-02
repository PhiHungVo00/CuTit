import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { expectedMigrationCount, readEnvKey, resolveMigrationTarget } from '../dist/services/deploy/migrateTarget.js';

/** Script migrate lên Neon (docs/superpowers/plans/2026-12-02-trien-khai-do-an.md, Task 1): phần thuần, không cần mạng. */
test('readEnvKey: đọc đúng khóa, bỏ ngoặc kép/export/chú thích, bỏ qua khóa khác', () => {
  const t = '# ghi chú\nOTHER=x\nexport NEON_DATABASE_URL="postgres://u:p@h/db"\r\nA=1\n';
  assert.equal(readEnvKey(t, 'NEON_DATABASE_URL'), 'postgres://u:p@h/db');
  assert.equal(readEnvKey(t, 'NEON'), undefined);
  assert.equal(readEnvKey("K='v'", 'K'), 'v');
  assert.equal(readEnvKey('NEON_DATABASE_URL=\n', 'NEON_DATABASE_URL'), undefined);
  assert.equal(readEnvKey('#NEON_DATABASE_URL=postgres://a@b/c', 'NEON_DATABASE_URL'), undefined);
});

test('resolveMigrationTarget: bỏ -pooler, ép sslmode=require, từ chối cục bộ/không phải Postgres', () => {
  const t = resolveMigrationTarget('postgresql://u:p@ep-a-1-pooler.ap-southeast-1.aws.neon.tech/becutit?sslmode=disable');
  assert.equal(t.host, 'ep-a-1.ap-southeast-1.aws.neon.tech');
  assert.equal(t.pooledInput, true);
  assert.match(t.url, /sslmode=require/);
  assert.doesNotMatch(t.url, /sslmode=disable/);
  assert.equal(t.database, 'becutit');
  assert.equal(resolveMigrationTarget('postgres://u:p@ep-b.neon.tech/x').pooledInput, false);
  assert.throws(() => resolveMigrationTarget('postgres://u:p@localhost:5432/x'), /cục bộ/);
  assert.throws(() => resolveMigrationTarget('postgres://u:p@127.0.0.1/x'), /cục bộ/);
  assert.throws(() => resolveMigrationTarget('mysql://u@h.example.com/x'), /postgres/);
  assert.throws(() => resolveMigrationTarget('postgres://u@h.example.com/'), /tên database/);
  assert.throws(() => resolveMigrationTarget('không phải url'), /không hợp lệ/);
});

test('expectedMigrationCount khớp số tệp .sql trong drizzle/', () => {
  const dir = new URL('../drizzle/', import.meta.url);
  const sqlFiles = readdirSync(dir).filter((f) => f.endsWith('.sql')).length;
  assert.equal(expectedMigrationCount(readFileSync(new URL('meta/_journal.json', dir), 'utf8')), sqlFiles);
  assert.throws(() => expectedMigrationCount('{}'), /entries/);
});
