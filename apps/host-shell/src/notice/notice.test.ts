// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NOTICE_KEY, onNotice, readNotice } from './notice';
import { clearNotice, showNotice } from './noticeActions';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('thông báo tài khoản', () => {
  it('đọc thông báo đã lưu khi mở app và nhận thay đổi từ các mô-đun nạp lười', () => {
    localStorage.setItem(NOTICE_KEY, 'signedOut');
    expect(readNotice()).toBe('signedOut');

    const listener = vi.fn();
    const unsubscribe = onNotice(listener);
    try {
      showNotice('accountDeleted');
      expect(readNotice()).toBe('accountDeleted');
      clearNotice();
      expect(readNotice()).toBeNull();
      expect(listener.mock.calls).toEqual([['accountDeleted'], [null]]);
    } finally {
      unsubscribe();
    }
  });

  it('vẫn báo trong phiên khi bộ nhớ bị chặn', () => {
    const denied = () => { throw new Error('Storage blocked'); };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(denied);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(denied);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(denied);
    const listener = vi.fn();
    const unsubscribe = onNotice(listener);
    try {
      expect(readNotice()).toBeNull();
      showNotice('mergedElsewhere');
      clearNotice();
      expect(listener.mock.calls).toEqual([['mergedElsewhere'], [null]]);
    } finally {
      unsubscribe();
    }
  });
});
