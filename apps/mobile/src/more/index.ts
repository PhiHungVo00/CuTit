import type { ComponentType } from 'react';

export type SubRouteProps = {
  onBack(): void;
  open(route: string): void;
};

/** Các màn con: khóa là đường dẫn như bản web (vd. '/cai-dat'). */
export const moreRoutes: Record<string, ComponentType<SubRouteProps>> = {};
