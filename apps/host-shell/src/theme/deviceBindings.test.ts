import { describe, expect, it } from 'vitest';
import { DEFAULT_DEVICE_SETTINGS } from '@vietlearning/state';
import { applyDocumentSettings, resolveTheme } from './deviceBindings';

const fakeRoot = () => {
  const attrs = new Map<string, string>();
  return {
    attrs,
    setAttribute: (k: string, v: string) => void attrs.set(k, v),
    removeAttribute: (k: string) => void attrs.delete(k),
    getAttribute: (k: string) => attrs.get(k) ?? null
  };
};

describe('resolveTheme', () => {
  it("'system' theo prefers-color-scheme", () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });
  it('lựa chọn cố định thắng media', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
});

describe('applyDocumentSettings', () => {
  it('theme system + media tối ⇒ data-theme=dark', () => {
    const root = fakeRoot();
    applyDocumentSettings(root, { ...DEFAULT_DEVICE_SETTINGS, theme: 'system' }, true);
    expect(root.getAttribute('data-theme')).toBe('dark');
  });
  it('reducedMotion ⇒ data-reduced-motion=true; tắt ⇒ bỏ thuộc tính', () => {
    const root = fakeRoot();
    applyDocumentSettings(root, { ...DEFAULT_DEVICE_SETTINGS, reducedMotion: true }, false);
    expect(root.getAttribute('data-reduced-motion')).toBe('true');
    applyDocumentSettings(root, { ...DEFAULT_DEVICE_SETTINGS, reducedMotion: false }, false);
    expect(root.getAttribute('data-reduced-motion')).toBeNull();
  });
});
