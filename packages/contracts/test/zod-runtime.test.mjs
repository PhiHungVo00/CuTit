import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AgeDeclareResponseSchema,
  AppVersionResponseSchema,
  AppVersionsConfigSchema,
  ContentEntrySchema,
  ProgressSnapshotSchema
} from '../dist/api/index.js';

test('timestamp UTC cũ chấp nhận phút và vẫn kiểm tra ngày thực', () => {
  const lockedUntil = '2024-02-29T10:15Z';
  assert.deepEqual(AgeDeclareResponseSchema.parse({ isAdult: false, lockedUntil }), { isAdult: false, lockedUntil });
  for (const invalid of ['2023-02-29T10:15Z', '2024-02-29T10:15+07:00', '2024-02-29T10:15']) {
    assert.equal(AgeDeclareResponseSchema.safeParse({ isAdult: false, lockedUntil: invalid }).success, false);
  }
});

test('hạn chót cập nhật đọc được cả hai dạng offset của chi nhánh cũ', () => {
  const schema = AppVersionsConfigSchema.shape.web.shape.minBuildEnforceAt;
  for (const timestamp of ['2026-12-01T10:00+07:00', '2026-12-01T10:00:30.123+0700']) {
    assert.equal(schema.parse(timestamp), timestamp);
  }
});

test('URL tải APK giữ nguyên chuỗi và kiểm tra tiền tố trên dữ liệu gốc', () => {
  const schema = AppVersionResponseSchema.shape.downloadUrl;
  const url = 'https://example.com/a.apk';
  assert.equal(schema.parse(url + ' '), url + ' ');
  assert.equal(schema.safeParse(' ' + url).success, false);
  assert.equal(schema.safeParse('https://').success, false);
});

test('cờ ngày mặc định độc lập giữa các lần đọc dữ liệu đồng bộ', () => {
  const schema = ProgressSnapshotSchema.shape.dayFlags;
  schema.parse(undefined).goalMet.push('2026-12-01');
  assert.deepEqual(schema.parse(undefined), { goalMet: [], frozen: [] });
});

test('mục nội dung cũ có thể thiếu doc', () => {
  const entry = {
    id: 'ben', kind: 'word', rev: 1, status: 'draft', origin: 'manual',
    hash: 'a'.repeat(64),
    editedByShort: null, editedAt: '2026-12-01', reviewedByShort: null, reviewedAt: null,
    rejectReason: null, deprecated: false
  };
  assert.deepEqual(ContentEntrySchema.parse(entry), entry);
  assert.deepEqual(ContentEntrySchema.parse({ ...entry, doc: undefined }), { ...entry, doc: undefined });
});
