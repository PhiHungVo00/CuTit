import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkIosPlist, REQUIRED_PLIST_KEYS } from './check-ios-plist.mjs';

const full = REQUIRED_PLIST_KEYS.map((k) => `<key>${k}</key><string>mô tả</string>`).join('\n');

test('plist đủ khóa thì không thiếu gì', () => {
  assert.deepEqual(checkIosPlist(full), []);
});
test('thiếu micro thì báo micro', () => {
  assert.deepEqual(checkIosPlist(full.replace(/<key>NSMicrophoneUsageDescription<\/key><string>[^<]*<\/string>/, '')), [
    'NSMicrophoneUsageDescription'
  ]);
});
test('khóa có chuỗi rỗng coi như thiếu', () => {
  assert.deepEqual(checkIosPlist(full.replace(/(NSCameraUsageDescription<\/key><string>)[^<]*/, '$1  ')), [
    'NSCameraUsageDescription'
  ]);
});
test('Info.plist thật của dự án đạt', () => {
  assert.deepEqual(checkIosPlist(readFileSync(new URL('../ios/App/App/Info.plist', import.meta.url), 'utf8')), []);
});
