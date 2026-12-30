import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AppVersionsAdminSchema,
  AppVersionsOverridesSchema,
  AppVersionsUpdateSchema
} from '../dist/api/index.js';

const ch = (over = {}) => ({
  latestBuild: 10,
  latestVersion: '1.2.0',
  minBuild: 2,
  notes: { vi: 'Ghi chú gốc', en: 'Original note' },
  ...over
});

test('AppVersionsAdminSchema chấp nhận cả dữ liệu cũ không có rn và dữ liệu mới có rn', () => {
  const baseChannels = { web: ch(), play: ch({ latestBuild: 0, latestVersion: '0.0.0', minBuild: 0, notes: null }), apk: ch() };
  assert.equal(
    AppVersionsAdminSchema.safeParse({ file: baseChannels, effective: baseChannels, overrides: {} }).success,
    true
  );

  const withRn = { ...baseChannels, rn: ch({ latestBuild: 1200, latestVersion: '1.2.0', minBuild: 1000 }) };
  assert.equal(
    AppVersionsAdminSchema.safeParse({
      file: withRn,
      effective: { ...withRn, rn: ch({ latestBuild: 1200, latestVersion: '1.2.0', minBuild: 1100 }) },
      overrides: { rn: { minBuild: 1100, notes: { vi: 'Cập nhật ngay', en: 'Update now' } } }
    }).success,
    true
  );

  // Dữ liệu overrides cũ không có rn vẫn hợp lệ; có rn vẫn hợp lệ
  assert.equal(AppVersionsOverridesSchema.safeParse({ web: { minBuild: 3 } }).success, true);
  assert.equal(AppVersionsOverridesSchema.safeParse({ rn: { minBuild: 1100 } }).success, true);
});

test('AppVersionsUpdateSchema hỗ trợ cập nhật/xóa rn và giữ ràng buộc chặt chẽ', () => {
  assert.equal(AppVersionsUpdateSchema.safeParse({ rn: { minBuild: 5 } }).success, true);
  assert.equal(AppVersionsUpdateSchema.safeParse({ rn: { minBuild: null, notes: null } }).success, true);
  assert.equal(
    AppVersionsUpdateSchema.safeParse({ rn: { notes: { vi: 'Cập nhật RN', en: 'Update RN' } } }).success,
    true
  );
  // Từ chối thiếu một ngôn ngữ hoặc minBuild âm hoặc kênh lạ
  assert.equal(AppVersionsUpdateSchema.safeParse({ rn: { notes: { vi: 'Thiếu en' } } }).success, false);
  assert.equal(AppVersionsUpdateSchema.safeParse({ rn: { notes: { vi: '   ', en: 'Ok' } } }).success, false);
  assert.equal(AppVersionsUpdateSchema.safeParse({ rn: { minBuild: -1 } }).success, false);
  assert.equal(AppVersionsUpdateSchema.safeParse({ rn: {} }).success, false);
  assert.equal(AppVersionsUpdateSchema.safeParse({ ios: { minBuild: 1 } }).success, false);
});
