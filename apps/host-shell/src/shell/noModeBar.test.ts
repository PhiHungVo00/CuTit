import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

// Dự án 2 Task 8: thanh đổi chế độ Cu Tít (Chat · Nhập vai · Gọi thoại · Camera) bị gỡ — lối vào chính là màn chat.
describe('gỡ CuTitModeBar', () => {
  it('không còn tệp CuTitModeBar', () => {
    expect(existsSync(new URL('./CuTitModeBar.tsx', import.meta.url))).toBe(false);
  });
  it.each(['ChatRoute', 'CallRoute', 'RoleplayRoute', 'CameraStudyTool'])('%s không dùng thanh chế độ', (name) => {
    const src = read(`../screens/cu-tit/${name}.tsx`);
    expect(src).not.toContain('CuTitModeBar');
    expect(src).not.toContain('mode-tabs');
  });
  it('CSS không còn kiểu của thanh chế độ', () => {
    const css = read('../styles/global.css');
    expect(css).not.toContain('.mode-tabs');
    expect(css).not.toContain('.mode-bar');
  });
  it('/nhap-vai có nút quay lại, /camera dẫn về chat thay cho màn riêng', () => {
    expect(read('../screens/cu-tit/RoleplayRoute.tsx')).toContain('BackBar');
    expect(existsSync(new URL('../screens/cu-tit/CameraRoute.tsx', import.meta.url))).toBe(false);
    expect(read('./navMap.ts')).toContain("'/camera': '/hoi-thoai'");
  });
});
