import { useMemo, useSyncExternalStore } from 'react';
import { contentRevision, getRoleplayScenarios } from '@vietlearning/content';
import { EventBus } from '@vietlearning/shared';

const subscribe = (notify: () => void) => EventBus.getInstance().subscribe('content:updated', notify);

export function useRoleplayScenarios() {
  const revision = useSyncExternalStore(subscribe, contentRevision);
  return useMemo(() => getRoleplayScenarios(), [revision]);
}
