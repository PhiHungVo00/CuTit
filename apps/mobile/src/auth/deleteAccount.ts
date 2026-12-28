import AsyncStorage from '@react-native-async-storage/async-storage';
import { resetLocalSync } from '../sync/syncEngine';
import { clearLocalAccountData } from './localAccountData';
import { session, type AuthUser } from './session';

export type DeleteMode = 'grace' | 'now';

const CLEANUP_KEY = 'cutit_rn_account_cleanup';
let pending: Promise<void> | undefined;
let serverDeletedOwner: string | undefined;

export function isDeletingAccount(): boolean {
  return Boolean(pending);
}

export async function resumeDeleteCleanup(): Promise<void> {
  const cleanup = await AsyncStorage.getItem(CLEANUP_KEY);
  if (!cleanup) return;
  let cleanupOwner: string | undefined;
  try {
    const marker: unknown = JSON.parse(cleanup);
    if (marker && typeof marker === 'object' && 'ownerId' in marker && typeof marker.ownerId === 'string' && marker.ownerId)
      cleanupOwner = marker.ownerId;
  } catch {
    // Marker "pending" từ bản cũ không có chủ: chỉ dọn dữ liệu cũ như trước.
  }
  let info: AuthUser | null;
  try {
    info = await session.info();
  } catch (error) {
    if ((error as { code?: string } | null)?.code !== 'E_SECURE_STORAGE_RESET') throw error;
    info = null;
  }
  if (info) return;
  await resetLocalSync(undefined, () => clearLocalAccountData(cleanupOwner));
  await AsyncStorage.removeItem(CLEANUP_KEY);
}

export function deleteOwnAccount(owner: AuthUser | null, mode: DeleteMode): Promise<void> {
  if (pending) return pending;
  const cleanupOwner = owner?.userId ?? serverDeletedOwner;
  pending = resetLocalSync(async () => {
    const current = await session.info();
    if (current?.userId !== owner?.userId || current?.kind !== owner?.kind) {
      if (current || owner?.userId !== serverDeletedOwner) throw new Error('session-changed');
    }
    await AsyncStorage.setItem(CLEANUP_KEY, JSON.stringify({ ownerId: cleanupOwner ?? null }));
    if (current) {
      try {
        await session.deleteAccount(mode);
      } catch (error) {
        const retained = await session.info().catch(() => undefined);
        if (retained !== null || (error as { code?: string } | null)?.code !== 'account_deleted') {
          if (retained?.userId === current.userId) await AsyncStorage.removeItem(CLEANUP_KEY);
          throw error;
        }
      }
      serverDeletedOwner = current.userId;
    }
  }, () => clearLocalAccountData(cleanupOwner)).then(async () => {
    await AsyncStorage.removeItem(CLEANUP_KEY);
    serverDeletedOwner = undefined;
  }).finally(() => {
    pending = undefined;
  });
  return pending;
}
