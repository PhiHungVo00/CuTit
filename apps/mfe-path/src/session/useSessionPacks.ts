import { useEffect } from 'react';
import { prefetchMediaPack, prefetchPack } from '@vietlearning/exercises';
import type { Dialect } from '@vietlearning/state';

export function useSessionPacks(unitId?: string, dialect?: Dialect) {
  useEffect(() => {
    if (unitId) void prefetchMediaPack(unitId);
  }, [unitId]);

  useEffect(() => {
    if (unitId && dialect) void prefetchPack(unitId, dialect);
  }, [unitId, dialect]);
}
