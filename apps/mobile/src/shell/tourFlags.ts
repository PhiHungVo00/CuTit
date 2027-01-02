import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules } from 'react-native';
import { authStorage } from '../auth/storage';

/** Cờ theo máy cho màn chào và hướng dẫn chiếu sáng từng màn (khớp `welcomeFlag.ts` của web). */
export const WELCOME_KEY = 'cutit_rn_welcome_seen';
export const TOUR_KEY = 'cutit_rn_tour_seen';
const FIRST_OPEN_KEY = 'cutit_rn_first_open';
const AUTH_KEY = 'becutit.auth';

/** Chạy sau khi dữ liệu Capacitor đã được bàn giao, trước khi quyết định mở hướng dẫn. */
export async function claimFirstGuidance(): Promise<boolean> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    if (keys.includes(FIRST_OPEN_KEY)) return false;
    const hasLocalData = keys.some(key => key.startsWith('cutit_rn_') || key === AUTH_KEY);
    const hasSecureSession = !hasLocalData && NativeModules.CuTitSecureStorage
      ? await authStorage.get(AUTH_KEY).then(value => value !== null, () => true)
      : false;
    await AsyncStorage.setItem(FIRST_OPEN_KEY, '1');
    return !hasLocalData && !hasSecureSession;
  } catch {
    return false;
  }
}

export function tourKey(id: string): string {
  return id === 'hoc' ? TOUR_KEY : `cutit_rn_tour_${id}`;
}

/** Không đọc được bộ nhớ => coi như đã xem để không hiện lại mỗi lần mở. */
export async function readTourSeen(id = 'hoc'): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(tourKey(id))) === '1';
  } catch {
    return true;
  }
}

export async function markTourSeen(id = 'hoc'): Promise<void> {
  try {
    await AsyncStorage.setItem(tourKey(id), '1');
  } catch {
    /* bộ nhớ lỗi: chỉ ẩn trong phiên này */
  }
}
