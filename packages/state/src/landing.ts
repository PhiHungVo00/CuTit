import { learnerStore, type UiLanguage } from './index.js';

/** Mở app từ trang giới thiệu (?lang=): theo ngôn ngữ của trang đó, trừ khi người học đã tự chọn trong app. */
export function applyLandingLanguage(uiLanguage: UiLanguage): void {
  learnerStore.setState((s) => (s.languageChosen ? s : { preferences: { ...s.preferences, uiLanguage } }));
}
