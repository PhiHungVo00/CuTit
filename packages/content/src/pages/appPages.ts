import pageData from '../data/app-pages.json' with { type: 'json' };

export interface AppPage {
  id: string;
  vi: Record<string, string>;
  en: Record<string, string>;
  reviewed: boolean;
}

export const APP_PAGE_MESSAGES = pageData;
export const APP_PAGES: readonly Omit<AppPage, 'reviewed'>[] = Object.entries(pageData)
  .map(([id, messages]) => ({ id, ...messages }));
