// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { UserChange, UserChangeReason } from '@vietlearning/api-client/session';
import { readNotice } from '../notice/notice';
import { showNotice } from '../notice/noticeActions';

const mockState = vi.hoisted(() => ({
  onUserChange: undefined as ((e: UserChange) => void) | undefined,
  blockedReason: vi.fn(() => null as 'signed_out' | 'merged_elsewhere' | null)
}));

vi.mock('@vietlearning/api-client', () => ({
  configureGateway: vi.fn(),
  request: vi.fn()
}));

vi.mock('@vietlearning/api-client/session', () => ({
  getAuthSession: () => ({
    onUserChange: (cb: (e: UserChange) => void) => {
      mockState.onUserChange = cb;
      return () => undefined;
    },
    blockedReason: mockState.blockedReason
  }),
  setGoogleIdTokenProvider: vi.fn()
}));

vi.mock('@vietlearning/native', () => ({
  configureGoogleIdentity: vi.fn(),
  getGoogleIdToken: vi.fn(),
  getLocalReminders: vi.fn(() => ({ cancelAll: vi.fn(async () => undefined) }))
}));

vi.mock('@vietlearning/state/sync', () => ({
  getSyncEngine: vi.fn(),
  startSync: vi.fn()
}));

vi.mock('../native/bootstrap', () => ({
  isNativeApp: false
}));

vi.mock('../audio/webSpeechFallback', () => ({
  registerWebSpeechFallback: vi.fn()
}));

vi.mock('../native/storage', () => ({
  preferencesStore: {}
}));

vi.mock('../native/pushWiring', () => ({
  startPushWiring: vi.fn(async () => undefined)
}));

function emit(reason: UserChangeReason): void {
  if (!mockState.onUserChange) throw new Error('bootstrap chưa đăng ký onUserChange');
  mockState.onUserChange({ reason, userId: reason === 'signed-out' ? null : 'user-1' });
}

beforeAll(async () => {
  await import('./bootstrap');
});

afterEach(() => {
  localStorage.clear();
  mockState.blockedReason.mockReset();
  mockState.blockedReason.mockReturnValue(null);
});

describe('xóa thông báo đăng nhập lại khi đã đăng nhập', () => {
  it.each<UserChangeReason>(['signed-in', 'merged', 'recovered'])(
    'gỡ signedOut khi nhận sự kiện %s',
    (reason) => {
      showNotice('signedOut');
      emit(reason);
      expect(readNotice()).toBeNull();
    }
  );

  it.each<UserChangeReason>(['signed-in', 'merged', 'recovered'])(
    'gỡ mergedElsewhere khi nhận sự kiện %s',
    (reason) => {
      showNotice('mergedElsewhere');
      emit(reason);
      expect(readNotice()).toBeNull();
    }
  );

  it.each<UserChangeReason>(['signed-in', 'merged', 'recovered'])(
    'giữ nguyên accountLocked và accountDeleted khi nhận sự kiện %s',
    (reason) => {
      showNotice('accountLocked');
      emit(reason);
      expect(readNotice()).toBe('accountLocked');

      showNotice('accountDeleted');
      emit(reason);
      expect(readNotice()).toBe('accountDeleted');
    }
  );

  it.each<UserChangeReason>(['guest', 'password-changed', 'pending-deletion', 'signed-out'])(
    'không xóa signedOut khi nhận sự kiện %s',
    (reason) => {
      showNotice('signedOut');
      emit(reason);
      expect(readNotice()).toBe('signedOut');
    }
  );
});
