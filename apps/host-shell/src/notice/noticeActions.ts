import { NOTICE_EVENT, NOTICE_KEY, type NoticeKey } from './notice';

export function showNotice(key: NoticeKey): void {
  try {
    localStorage.setItem(NOTICE_KEY, key);
  } catch {
    /* chế độ riêng tư: vẫn báo trong phiên này */
  }
  window.dispatchEvent(new CustomEvent(NOTICE_EVENT, { detail: key }));
}

export function clearNotice(): void {
  try {
    localStorage.removeItem(NOTICE_KEY);
  } catch {
    /* bỏ qua */
  }
  window.dispatchEvent(new CustomEvent(NOTICE_EVENT, { detail: null }));
}
