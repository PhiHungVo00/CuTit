import type { PrefIcon } from './parts';

/** Thứ tự nhóm trong mục lục Cài đặt (đồng thời là id trong URL /cai-dat/:nhom) */
export const SETTINGS_GROUPS = ['giao-dien', 'ngon-ngu', 'hoc', 'am-thanh', 'chuyen-dong', 'quyen-rieng-tu', 'tai-khoan'] as const;
export type SettingsGroupId = (typeof SETTINGS_GROUPS)[number];

/** Icon của giao diện mới (symbol `cu-<id>`): có sẵn trong index.html (tab) hoặc CuSprite */
export const GROUP_CU_ICON: Record<SettingsGroupId, PrefIcon> = {
  'giao-dien': 'sun',
  'ngon-ngu': 'chat',
  hoc: 'book',
  'am-thanh': 'mic',
  'chuyen-dong': 'repeat',
  'quyen-rieng-tu': 'lock',
  'tai-khoan': 'user'
};
