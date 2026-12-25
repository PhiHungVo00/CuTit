import AsyncStorage from '@react-native-async-storage/async-storage';
import type { KeyValue } from '@vietlearning/api-client/config';

/** Kho phiên đăng nhập trên thiết bị (thay cho localStorage của web). */
export const authStorage: KeyValue = {
  async get(key: string): Promise<string | null> {
    return AsyncStorage.getItem(key);
  },
  async set(key: string, value: string): Promise<void> {
    await AsyncStorage.setItem(key, value);
  },
  async remove(key: string): Promise<void> {
    await AsyncStorage.removeItem(key);
  },
};
