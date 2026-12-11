/**
 * Kiểm Info.plist của app iOS có đủ khóa mô tả quyền. Thiếu khóa nào thì iOS làm app SẬP ngay khi xin quyền đó.
 * Dùng: node scripts/check-ios-plist.mjs [đường-dẫn-Info.plist]  (thoát mã 1 nếu thiếu)
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const REQUIRED_PLIST_KEYS = [
  'NSCameraUsageDescription',
  'NSMicrophoneUsageDescription',
  'NSPhotoLibraryUsageDescription'
];

/** @param {string} plistXml @returns {string[]} khóa còn thiếu hoặc có chuỗi rỗng (rỗng = đạt) */
export function checkIosPlist(plistXml) {
  return REQUIRED_PLIST_KEYS.filter((key) => {
    const m = new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plistXml);
    return !m || m[1].trim() === '';
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] ?? new URL('../ios/App/App/Info.plist', import.meta.url);
  const missing = checkIosPlist(readFileSync(file, 'utf8'));
  if (missing.length > 0) {
    console.error(`Info.plist thiếu khóa quyền: ${missing.join(', ')}`);
    process.exit(1);
  }
  console.log('Info.plist đủ khóa quyền.');
}
