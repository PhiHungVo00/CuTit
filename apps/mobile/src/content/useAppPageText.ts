import { useSyncExternalStore } from 'react';
import { APP_PAGE_MESSAGES, appPageBaseHash, isGuardedAppPage } from '../../../../packages/content/src/pages/appPages';
import { getContentSource } from '../../../../packages/content/src/source';
import { useUiLanguage } from '../i18n';
import { contentRevision, subscribeContent } from './source';

/**
 * Chữ của trang do quản trị phát hành (Hướng dẫn, Trợ giúp, Điều khoản, Quyền riêng tư, Xóa tài khoản),
 * khớp `apps/host-shell/src/content/useAppPageText.ts`. Thiếu mục nào thì dùng chữ đóng gói trong app.
 */
export function useAppPageText<T extends (...args: never[]) => string>(id: keyof typeof APP_PAGE_MESSAGES, bundled: T): T {
  useSyncExternalStore(subscribeContent, contentRevision, contentRevision);
  const language = useUiLanguage();
  const page = getContentSource().appPages?.find(item => item.id === id);
  // Trang pháp lý chỉ áp bản phát hành khi dấu vết trùng chữ đóng gói của chính bản app này.
  const published = page && (!isGuardedAppPage(id) || page.baseHash === appPageBaseHash(APP_PAGE_MESSAGES[id]))
    ? (page[language] as Record<string, string | undefined>)
    : undefined;
  if (!published) return bundled;
  return ((...args: Parameters<T>) => published[String(args[0])]?.trim() || bundled(...args)) as T;
}
