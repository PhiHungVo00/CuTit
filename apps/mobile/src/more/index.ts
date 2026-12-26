import type { ComponentType } from 'react';
import { CultureSubScreen } from './CultureSubScreen';
import { DialectSubScreen } from './DialectSubScreen';
import { DrillSubScreen } from './DrillSubScreen';
import { HelpSubScreen } from './HelpSubScreen';
import { HonorificSubScreen } from './HonorificSubScreen';
import { ProgressSubScreen } from './ProgressSubScreen';
import { RoleplaySubScreen } from './RoleplaySubScreen';
import { SentenceSubScreen } from './SentenceSubScreen';
import { SettingsSubScreen, StudySettingsSubScreen } from './SettingsSubScreen';
import { ToneGymSubScreen } from './ToneGymSubScreen';
import { ToneLabSubScreen } from './ToneLabSubScreen';

export type SubRouteProps = {
  onBack(): void;
  open(route: string): void;
};

/** Các màn con: khóa là đường dẫn như bản web (vd. '/cai-dat'). */
export const moreRoutes: Record<string, ComponentType<SubRouteProps>> = {
  '/cai-dat': SettingsSubScreen,
  '/cai-dat/hoc': StudySettingsSubScreen,
  '/tien-do': ProgressSubScreen,
  '/tro-giup': HelpSubScreen,
  '/luyen-tap': DrillSubScreen,
  '/ghep-cau': SentenceSubScreen,
  '/phuong-ngu': DialectSubScreen,
  '/xung-ho': HonorificSubScreen,
  '/van-hoa': CultureSubScreen,
  '/nhap-vai': RoleplaySubScreen,
  '/phong-thanh': ToneGymSubScreen,
  '/phat-am': ToneLabSubScreen,
};
