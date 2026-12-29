import { useSyncExternalStore } from 'react';
import { APP_PAGE_MESSAGES, appPageBaseHash, isGuardedAppPage, type GuardedAppPageId } from '../../../../packages/content/src/pages/appPages';
import { getContentSource } from '../../../../packages/content/src/source';
import { useUiLanguage } from '../i18n';
import { getBundledLegalPageMessage } from '../i18n/help';
import { contentRevision, subscribeContent } from './source';

function bundledLegalHash(id: GuardedAppPageId): string | undefined {
  const base = APP_PAGE_MESSAGES[id];
  // Kiểm tất cả khóa được phép ở cả hai ngôn ngữ: hash web không chứng minh chữ khác trong RN.
  for (const language of ['vi', 'en'] as const) {
    for (const [key, value] of Object.entries(base[language])) {
      if (getBundledLegalPageMessage(id, language, key) !== value) return undefined;
    }
  }
  return appPageBaseHash(base);
}

/**
 * Chữ của trang do quản trị phát hành (Hướng dẫn, Trợ giúp, Điều khoản, Quyền riêng tư, Xóa tài khoản),
 * khớp `apps/host-shell/src/content/useAppPageText.ts`. Thiếu mục nào thì dùng chữ đóng gói trong app.
 */
export function useAppPageText<T extends (...args: never[]) => string>(id: keyof typeof APP_PAGE_MESSAGES, bundled: T): T {
  useSyncExternalStore(subscribeContent, contentRevision, contentRevision);
  const language = useUiLanguage();
  const page = getContentSource().appPages?.find(item => item.id === id);
  const guarded = isGuardedAppPage(id);
  const baseHash = guarded ? bundledLegalHash(id) : undefined;
  // Phải đã duyệt và dấu vết phải trùng chữ RN thực tế; không chấp nhận thiếu hash.
  const published = page?.reviewed === true && (!guarded || (baseHash !== undefined && page.baseHash === baseHash))
    ? (page[language] as Record<string, string | undefined>)
    : undefined;
  if (!published) return bundled;
  const allowed = APP_PAGE_MESSAGES[id][language];
  // Không cho gói hỏng/cũ đổi các bước bắt buộc chỉ có trong RN (ví dụ cách xóa tài khoản).
  return ((...args: Parameters<T>) => {
    const key = String(args[0]);
    return (Object.hasOwn(allowed, key) ? published[key]?.trim() : undefined) || bundled(...args);
  }) as T;
}
