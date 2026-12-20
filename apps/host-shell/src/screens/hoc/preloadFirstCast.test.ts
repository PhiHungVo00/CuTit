// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { CU_CAST } from '@vietlearning/ui/cu-icon';
import { preloadFirstCast } from './preloadFirstCast';

const store = (value: string | null) => ({ getItem: () => value });
const links = () => [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="image"]')];

afterEach(() => {
  links().forEach((l) => l.remove());
  window.history.replaceState(null, '', '/');
});

describe('Tải trước hình Bà Năm cho người mới ở màn Học', () => {
  it('người mới (chưa có bản lưu) ở "/": thêm preload ưu tiên cao, đúng URL thẻ <img> của PathHome', () => {
    expect(preloadFirstCast(document, store(null))).toBe(true);
    const [link] = links();
    expect(link?.href).toBe(CU_CAST.elder);
    expect(link?.getAttribute('fetchpriority')).toBe('high');
    expect(link?.crossOrigin).toBeNull();
  });

  it('bản lưu chưa học bài nào vẫn là người mới', () => {
    const saved = JSON.stringify({ state: { lessons: {}, testedOut: {} }, version: 1 });
    expect(preloadFirstCast(document, store(saved))).toBe(true);
  });

  it('đã học bài hoặc đã vượt chương: không tải trước', () => {
    const learned = JSON.stringify({ state: { lessons: { u0al1: { stars: 3 } }, testedOut: {} } });
    const testedOut = JSON.stringify({ state: { lessons: {}, testedOut: { u0a: true } } });
    expect(preloadFirstCast(document, store(learned))).toBe(false);
    expect(preloadFirstCast(document, store(testedOut))).toBe(false);
    expect(links()).toHaveLength(0);
  });

  it('màn khác hoặc bản lưu hỏng: không tải trước', () => {
    window.history.replaceState(null, '', '/xung-ho');
    expect(preloadFirstCast(document, store(null))).toBe(false);
    window.history.replaceState(null, '', '/');
    expect(preloadFirstCast(document, store('{hỏng'))).toBe(false);
    expect(links()).toHaveLength(0);
  });
});
