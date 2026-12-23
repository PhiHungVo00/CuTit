import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import Fastify from 'fastify';
import { closeOnSignal } from '../dist/lib/closeOnSignal.js';

/** S1.7 — systemd gửi SIGTERM khi cập nhật: trả lời xong request đang chạy rồi mới thoát. */

const quiet = { info() {}, error() {} };
const settle = async (codes) => {
  for (let i = 0; i < 100 && !codes.length; i++) await sleep(10);
};

test('SIGTERM: request đang chạy được trả lời xong, rồi thoát mã 0', async () => {
  const app = Fastify();
  let entered;
  const started = new Promise((r) => (entered = r));
  app.get('/cham', async () => {
    entered();
    await sleep(100);
    return { ok: true };
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const proc = new EventEmitter();
  const codes = [];
  closeOnSignal(app, { proc, exit: (c) => codes.push(c), log: quiet });
  const res = fetch(`http://127.0.0.1:${app.server.address().port}/cham`);
  await started;
  proc.emit('SIGTERM');
  assert.deepEqual(codes, [], 'chưa thoát khi request còn chạy');
  const r = await res;
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  await settle(codes);
  assert.deepEqual(codes, [0]);
});

test('đóng bị treo: quá hạn thì thoát mã 1 để systemd không phải chờ', async () => {
  const proc = new EventEmitter();
  const codes = [];
  closeOnSignal({ close: () => new Promise(() => {}) }, { proc, exit: (c) => codes.push(c), log: quiet, timeoutMs: 30 });
  proc.emit('SIGTERM');
  await settle(codes);
  assert.deepEqual(codes, [1]);
});

test('hai tín hiệu liên tiếp chỉ đóng một lần; đóng lỗi thì thoát mã 1', async () => {
  const proc = new EventEmitter();
  const codes = [];
  let closes = 0;
  closeOnSignal({ close: async () => { closes++; throw new Error('hỏng'); } }, { proc, exit: (c) => codes.push(c), log: quiet });
  proc.emit('SIGTERM');
  proc.emit('SIGINT');
  await settle(codes);
  assert.equal(closes, 1);
  assert.deepEqual(codes, [1]);
});
