import test from 'node:test';
import assert from 'node:assert/strict';
import { PG_CLIENT_OPTIONS } from '../dist/db/client.js';

/** Kế hoạch Azure Task 1: kết nối Postgres rảnh phải tự đóng để Neon được ngủ */
test('PG_CLIENT_OPTIONS: pool 10 kết nối, đóng kết nối rảnh sau 60 giây', () => {
  assert.equal(PG_CLIENT_OPTIONS.max, 10);
  assert.equal(PG_CLIENT_OPTIONS.idle_timeout, 60);
  assert.equal(typeof PG_CLIENT_OPTIONS.onnotice, 'function');
});
