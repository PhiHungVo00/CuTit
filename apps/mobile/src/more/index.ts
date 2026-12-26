import type { ComponentType } from 'react';
import { DrillSubScreen } from './DrillSubScreen';
import { HelpSubScreen } from './HelpSubScreen';
import { ProgressSubScreen } from './ProgressSubScreen';
import { SentenceSubScreen } from './SentenceSubScreen';
import { SettingsSubScreen } from './SettingsSubScreen';

export type SubRouteProps = {
  onBack(): void;
  open(route: string): void;
};

/** Các màn con: khóa là đường dẫn như bản web (vd. '/cai-dat'). */
export const moreRoutes: Record<string, ComponentType<SubRouteProps>> = {
  '/cai-dat': SettingsSubScreen,
  '/tien-do': ProgressSubScreen,
  '/tro-giup': HelpSubScreen,
  '/luyen-tap': DrillSubScreen,
  '/ghep-cau': SentenceSubScreen,
};
