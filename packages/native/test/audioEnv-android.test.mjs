import test from 'node:test';
import assert from 'node:assert/strict';

// Giả lập cầu native Android của Capacitor trước khi nạp module.
globalThis.androidBridge = {};
const { Capacitor } = await import('@capacitor/core');
let reply = {};
let fail = false;
Capacitor.PluginHeaders = [{ name: 'AudioEnv', methods: [{ name: 'isSilent', rtype: 'promise' }] }];
Capacitor.nativePromise = async () => {
  if (fail) throw new Error('native');
  return reply;
};
const { getAudioEnv } = await import('../dist/index.js');

test('Android: isMusicActive đọc trường mới, giữ nguyên isSilent', async () => {
  reply = { silent: true, isMusicActive: false };
  assert.equal(await getAudioEnv().isSilent(), true);
  assert.equal(await getAudioEnv().isMusicActive(), false);

  reply = { silent: true, isMusicActive: true };
  assert.equal(await getAudioEnv().isSilent(), true);
  assert.equal(await getAudioEnv().isMusicActive(), true);

  reply = { silent: false, isMusicActive: false };
  assert.equal(await getAudioEnv().isSilent(), false);
  assert.equal(await getAudioEnv().isMusicActive(), false);
});

test('Android: APK cũ thiếu trường isMusicActive ⇒ coi như false', async () => {
  reply = { silent: true };
  assert.equal(await getAudioEnv().isMusicActive(), false);
  assert.equal(await getAudioEnv().isSilent(), true);
});

test('Android: lỗi cầu nối ⇒ coi như không có nhạc khác', async () => {
  fail = true;
  assert.equal(await getAudioEnv().isMusicActive(), false);
  assert.equal(await getAudioEnv().isSilent(), false);
  fail = false;
});
