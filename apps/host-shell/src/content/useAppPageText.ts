import { useMemo, useSyncExternalStore } from 'react';
import { contentRevision, getContentSource } from '@vietlearning/content';
import { APP_PAGE_MESSAGES, appPageBaseHash, isGuardedAppPage } from '@vietlearning/content/pages';
import { EventBus } from '@vietlearning/shared';
import { defineMessages, useUiLanguage } from '@vietlearning/state';

const subscribe = (notify: () => void) => EventBus.getInstance().subscribe('content:updated', notify);

export function useAppPageText<Page extends keyof typeof APP_PAGE_MESSAGES>(id: Page) {
  useSyncExternalStore(subscribe, contentRevision, contentRevision);
  const language = useUiLanguage();
  const bundledPage = APP_PAGE_MESSAGES[id];
  const messages = useMemo(() => defineMessages<Record<string, string>>(bundledPage.vi, bundledPage.en), [bundledPage]);
  const bundledText = messages.useT();
  const page = getContentSource().appPages?.find((item) => item.id === id);
  // Trang pháp lý chỉ áp bản phát hành khi dấu vết trùng chữ đóng gói của chính bản app này.
  const published = page && (!isGuardedAppPage(id) || page.baseHash === appPageBaseHash(bundledPage))
    ? page[language]
    : undefined;
  return (key: Extract<keyof typeof APP_PAGE_MESSAGES[Page]['vi'], string>) => published?.[key]?.trim() || bundledText(key);
}
