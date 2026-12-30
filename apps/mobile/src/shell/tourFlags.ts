import AsyncStorage from '@react-native-async-storage/async-storage';

/** Cờ theo máy cho màn chào và hướng dẫn chiếu sáng từng màn (khớp `welcomeFlag.ts` của web). */
export const WELCOME_KEY = 'cutit_rn_welcome_seen';
export const TOUR_KEY = 'cutit_rn_tour_seen';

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
