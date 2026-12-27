import pageData from '../data/app-pages.json' with { type: 'json' };

export interface AppPage {
  id: string;
  vi: Record<string, string>;
  en: Record<string, string>;
  /** Dấu vết (hash ổn định) của chữ đóng gói lúc Gateway lưu trang pháp lý. */
  baseHash?: string;
  reviewed: boolean;
}

export const APP_PAGE_MESSAGES = pageData;
export const APP_PAGES: readonly Omit<AppPage, 'reviewed'>[] = Object.entries(pageData)
  .map(([id, messages]) => ({ id, ...messages }));

/** Các trang pháp lý chỉ áp bản phát hành khi dấu vết khớp chữ đóng gói trong app. */
export const GUARDED_APP_PAGE_IDS = ['page-privacy', 'page-terms', 'page-delete-account'] as const;
export type GuardedAppPageId = (typeof GUARDED_APP_PAGE_IDS)[number];

export function isGuardedAppPage(id: string): id is GuardedAppPageId {
  return GUARDED_APP_PAGE_IDS.some((guarded) => guarded === id);
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Dấu vết ổn định (64-bit, 16 ký tự hex thường) của chữ đóng gói (`vi` + `en`), hàm thuần dùng chung server/app. */
export function appPageBaseHash(page: { vi: Record<string, string>; en: Record<string, string> }): string {
  const s = canonical({ vi: page.vi, en: page.en });
  let a = 0x811c9dc5;
  let b = 0xdeadbeef ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x85ebca6b);
    b = (b << 13) | (b >>> 19);
  }
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b);
  b = Math.imul(b ^ (b >>> 13), 0xc2b2ae35);
  return `${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`;
}
