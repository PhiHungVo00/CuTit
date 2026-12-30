import AsyncStorage from '@react-native-async-storage/async-storage';
import { RnAppVersionResponseSchema, type RnAppVersionResponse } from './schema';

export const UPDATE_STATE_KEY = 'cutit_rn_update_v1';

export interface UpdateState {
  lastCheckAt: number;
  lastResponse: RnAppVersionResponse | null;
  snoozedBuild: number;
  snoozedUntil: number;
}

export interface UpdateStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

const EMPTY: UpdateState = {
  lastCheckAt: 0,
  lastResponse: null,
  snoozedBuild: 0,
  snoozedUntil: 0,
};

function parseResponse(value: unknown): RnAppVersionResponse | null {
  const parsed = RnAppVersionResponseSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function createUpdateStorage(adapter: UpdateStorageAdapter = AsyncStorage) {
  let cache: UpdateState = { ...EMPTY };
  let hydrated = false;

  const hydrate = async (): Promise<UpdateState> => {
    try {
      const raw = await adapter.getItem(UPDATE_STATE_KEY);
      if (raw) {
        const value = JSON.parse(raw) as Partial<UpdateState>;
        cache = {
          lastCheckAt: typeof value.lastCheckAt === 'number' ? value.lastCheckAt : 0,
          lastResponse: parseResponse(value.lastResponse),
          snoozedBuild: typeof value.snoozedBuild === 'number' ? value.snoozedBuild : 0,
          snoozedUntil: typeof value.snoozedUntil === 'number' ? value.snoozedUntil : 0,
        };
      }
    } catch {
      cache = { ...EMPTY };
    }
    hydrated = true;
    return cache;
  };

  const read = (): UpdateState => cache;

  const write = (patch: Partial<UpdateState>): UpdateState => {
    cache = { ...cache, ...patch };
    void adapter.setItem(UPDATE_STATE_KEY, JSON.stringify(cache)).catch(() => undefined);
    return cache;
  };

  const isHydrated = () => hydrated;

  const reset = () => {
    cache = { ...EMPTY };
    hydrated = false;
  };

  return { hydrate, read, write, isHydrated, reset };
}

export type UpdateStateStore = ReturnType<typeof createUpdateStorage>;
