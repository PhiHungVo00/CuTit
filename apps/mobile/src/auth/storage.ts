import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules } from 'react-native';
import type { KeyValue } from '@vietlearning/api-client/config';

export function migratingSessionStorage(secure: KeyValue, legacy: KeyValue): KeyValue {
  let pending = Promise.resolve();
  function serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = pending.then(operation);
    pending = next.then(() => undefined, () => undefined);
    return next;
  }

  return {
    get: key => serialize(async () => {
      const saved = await secure.get(key);
      if (saved !== null) {
        await legacy.remove(key).catch(() => undefined);
        return saved;
      }
      const old = await legacy.get(key);
      if (old === null) return null;
      await secure.set(key, old);
      await legacy.remove(key).catch(() => undefined);
      return old;
    }),
    set: (key, value) => serialize(async () => {
      await secure.set(key, value);
      await legacy.remove(key).catch(() => undefined);
    }),
    remove: key => serialize(async () => {
      // Xóa bản cũ trước để lần đọc sau không khôi phục phiên đã đăng xuất,
      // nhưng vẫn luôn xóa kho bảo mật kể cả khi xóa bản cũ lỗi.
      let legacyError: unknown;
      let hasLegacyError = false;
      try {
        await legacy.remove(key);
      } catch (err) {
        legacyError = err;
        hasLegacyError = true;
      }
      await secure.remove(key);
      if (hasLegacyError) throw legacyError;
    }),
  };
}

function secureStorage(): KeyValue {
  const native = NativeModules.CuTitSecureStorage as KeyValue | undefined;
  if (!native) throw new Error('secure-session-storage-unavailable');
  return native;
}

export const authStorage = migratingSessionStorage({
  get: async key => secureStorage().get(key),
  set: async (key, value) => secureStorage().set(key, value),
  remove: async key => secureStorage().remove(key),
}, {
  get: key => AsyncStorage.getItem(key),
  set: (key, value) => AsyncStorage.setItem(key, value),
  remove: key => AsyncStorage.removeItem(key),
});
