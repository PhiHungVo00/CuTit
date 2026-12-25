import { useSyncExternalStore } from 'react';
import { APP_PAGE_MESSAGES, contentRevision, getContentSource } from '@vietlearning/content';
import { EventBus } from '@vietlearning/shared';
import { useUiLanguage } from '@vietlearning/state';

const subscribe = (notify: () => void) => EventBus.getInstance().subscribe('content:updated', notify);

export function useAppPageText<Page extends keyof typeof APP_PAGE_MESSAGES>(id: Page) {
  useSyncExternalStore(subscribe, contentRevision, contentRevision);
  const language = useUiLanguage();
  const bundled: Record<string, string> = APP_PAGE_MESSAGES[id][language];
  const published = getContentSource().appPages?.find((page) => page.id === id)?.[language];
  return (key: Extract<keyof typeof APP_PAGE_MESSAGES[Page]['vi'], string>) => published?.[key]?.trim() || bundled[key];
}
