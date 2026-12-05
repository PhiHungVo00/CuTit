/** Khóa và kho dự phòng (localStorage) của phiên người dùng */
import type { KeyValue } from '../index.js';

export const AUTH_STORAGE_KEY = 'becutit.auth';

export const localStorageKV: KeyValue = {
  get: async (k) => {
    try {
      return globalThis.localStorage?.getItem(k) ?? null;
    } catch {
      return null;
    }
  },
  set: async (k, v) => {
    try {
      globalThis.localStorage?.setItem(k, v);
    } catch {
      /* chế độ riêng tư: chỉ giữ trong phiên */
    }
  },
  remove: async (k) => {
    try {
      globalThis.localStorage?.removeItem(k);
    } catch {
      /* bỏ qua */
    }
  }
};
