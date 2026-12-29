/**
 * Đa ngôn ngữ giao diện (vi/en) giống `packages/state/src/i18n.ts`.
 * Kiểu an toàn: từ điển `en` phải có ĐÚNG các khóa của `vi`.
 */
import { useCallback } from 'react';
import {
  getDeviceSettings,
  updateDeviceSettings,
  useDeviceSettings,
  type UiLanguage,
} from '../more/deviceSettings';

export type { UiLanguage };
export type MessageVars = Record<string, string | number>;

function format(template: string, vars?: MessageVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export interface Messages<K extends string> {
  useT(): (key: K, vars?: MessageVars) => string;
  t(key: K, vars?: MessageVars): string;
  /** Dịch theo ngôn ngữ đã biết, cho mã thuần không đọc cài đặt. */
  in(lang: UiLanguage, key: K, vars?: MessageVars): string;
}

export function defineMessages<const V extends Record<string, string>>(
  vi: V,
  en: { [K in keyof V]: string },
): Messages<Extract<keyof V, string>> {
  type K = Extract<keyof V, string>;
  const dicts: Record<UiLanguage, Record<string, string>> = { vi, en };
  const lookup = (lang: UiLanguage, key: K, vars?: MessageVars) =>
    format(dicts[lang]?.[key] ?? vi[key] ?? key, vars);
  return {
    useT() {
      const { uiLanguage } = useDeviceSettings();
      return useCallback((key: K, vars?: MessageVars) => lookup(uiLanguage, key, vars), [uiLanguage]);
    },
    t: (key, vars) => lookup(getDeviceSettings().uiLanguage, key, vars),
    in: lookup,
  };
}

export function useUiLanguage(): UiLanguage {
  return useDeviceSettings().uiLanguage;
}

export function getUiLanguage(): UiLanguage {
  return getDeviceSettings().uiLanguage;
}

export function setUiLanguage(uiLanguage: UiLanguage): Promise<void> {
  return updateDeviceSettings({ uiLanguage });
}
