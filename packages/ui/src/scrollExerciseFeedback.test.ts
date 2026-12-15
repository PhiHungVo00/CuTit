// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { scrollExerciseFeedback, scrollWithMotionPreference } from './scrollExerciseFeedback';

afterEach(() => {
  delete document.documentElement.dataset.reducedMotion;
  vi.unstubAllGlobals();
});

describe('cuộn đến phản hồi bài', () => {
  it.each([
    [false, false, 'smooth'],
    [true, false, 'instant'],
    [false, true, 'instant'],
    [true, true, 'instant']
  ] as const)('công tắc app %s, hệ điều hành %s ⇒ %s', (app, system, behavior) => {
    if (app) document.documentElement.dataset.reducedMotion = 'true';
    const media = vi.fn(() => ({ matches: system }));
    vi.stubGlobal('matchMedia', media);
    const node = document.createElement('div');
    const scroll = vi.fn();
    Object.defineProperty(node, 'scrollIntoView', { value: scroll });
    scrollExerciseFeedback(node);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'nearest', behavior });
    if (!app) expect(media).toHaveBeenCalledExactlyOnceWith('(prefers-reduced-motion: reduce)');
  });

  it('không lỗi nếu phản hồi chưa hiện hoặc engine không có scrollIntoView', () => {
    expect(() => scrollExerciseFeedback(null)).not.toThrow();
    expect(() => scrollExerciseFeedback(document.createElement('div'))).not.toThrow();
  });

  it('giữ vị trí giữa của thẻ văn hoá khi tắt cuộn mượt', () => {
    document.documentElement.dataset.reducedMotion = 'true';
    const node = document.createElement('li');
    const scroll = vi.fn();
    Object.defineProperty(node, 'scrollIntoView', { value: scroll });
    scrollWithMotionPreference(node, 'center');
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'center', behavior: 'instant' });
  });
});
