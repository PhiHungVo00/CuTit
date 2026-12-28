import {
  deleteOwnAccount,
  resumeDeleteCleanup,
} from '../src/auth/deleteAccount';

const mockStorage = new Map<string, string>();
const mockInfo = jest.fn();
const mockDeleteAccount = jest.fn();
const mockResetLocalSync = jest.fn();
const mockClearLocalAccountData = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (k: string) => mockStorage.get(k) ?? null,
    setItem: async (k: string, v: string) => {
      mockStorage.set(k, v);
    },
    removeItem: async (k: string) => {
      mockStorage.delete(k);
    },
  },
}));

jest.mock('../src/auth/session', () => ({
  session: {
    info: () => mockInfo(),
    deleteAccount: (mode: string) => mockDeleteAccount(mode),
  },
}));

jest.mock('../src/sync/syncEngine', () => ({
  resetLocalSync: async (
    deleteAccount?: () => Promise<unknown>,
    clearDeviceData?: () => Promise<void>,
  ) => {
    mockResetLocalSync();
    await deleteAccount?.();
    await clearDeviceData?.();
  },
}));

jest.mock('../src/auth/localAccountData', () => ({
  clearLocalAccountData: (ownerId?: string) => mockClearLocalAccountData(ownerId),
}));

const owner = {
  userId: 'u-1',
  kind: 'account' as const,
  recoveryCode: null,
  providers: ['password' as const],
};

beforeEach(() => {
  mockStorage.clear();
  jest.resetAllMocks();
  mockInfo.mockResolvedValue(owner);
  mockDeleteAccount.mockResolvedValue(undefined);
  mockClearLocalAccountData.mockResolvedValue(undefined);
});

test('resumeDeleteCleanup does nothing when no cleanup flag is saved', async () => {
  await resumeDeleteCleanup();
  expect(mockInfo).not.toHaveBeenCalled();
  expect(mockResetLocalSync).not.toHaveBeenCalled();
});

test('resumeDeleteCleanup clears local data when session was reset by corrupt keystore', async () => {
  mockStorage.set('cutit_rn_account_cleanup', 'pending');
  mockInfo.mockRejectedValueOnce(
    Object.assign(new Error('reset'), { code: 'E_SECURE_STORAGE_RESET' }),
  );
  await resumeDeleteCleanup();
  expect(mockClearLocalAccountData).toHaveBeenCalledWith(undefined);
  expect(mockStorage.has('cutit_rn_account_cleanup')).toBe(false);
});

test('resumeDeleteCleanup rethrows transient session errors without wiping local data', async () => {
  mockStorage.set('cutit_rn_account_cleanup', 'pending');
  mockInfo.mockRejectedValueOnce(new Error('keystore busy'));
  await expect(resumeDeleteCleanup()).rejects.toThrow('keystore busy');
  expect(mockClearLocalAccountData).not.toHaveBeenCalled();
  expect(mockStorage.get('cutit_rn_account_cleanup')).toBe('pending');
});

test('deleteOwnAccount keeps original error and pending flag when session check fails after delete error', async () => {
  mockInfo
    .mockResolvedValueOnce(owner)
    .mockRejectedValueOnce(new Error('storage check failed'));
  mockDeleteAccount.mockRejectedValueOnce(new Error('network down'));
  await expect(deleteOwnAccount(owner, 'now')).rejects.toThrow('network down');
  expect(JSON.parse(mockStorage.get('cutit_rn_account_cleanup')!)).toEqual({ ownerId: owner.userId });
  expect(mockClearLocalAccountData).not.toHaveBeenCalled();
});

test('deleteOwnAccount rejects when the active session changed before deletion', async () => {
  mockInfo.mockResolvedValueOnce({ ...owner, userId: 'u-2' });
  await expect(deleteOwnAccount(owner, 'grace')).rejects.toThrow('session-changed');
  expect(mockDeleteAccount).not.toHaveBeenCalled();
  expect(mockClearLocalAccountData).not.toHaveBeenCalled();
});

test('deleteOwnAccount completes local cleanup when server reports account_deleted and session is gone', async () => {
  mockInfo.mockResolvedValueOnce(owner).mockResolvedValueOnce(null);
  mockDeleteAccount.mockRejectedValueOnce(
    Object.assign(new Error('gone'), { code: 'account_deleted' }),
  );
  await deleteOwnAccount(owner, 'now');
  expect(mockClearLocalAccountData).toHaveBeenCalledWith(owner.userId);
  expect(mockStorage.has('cutit_rn_account_cleanup')).toBe(false);
});

test('resumed cleanup uses only the deleted owner recorded in the marker', async () => {
  mockStorage.set('cutit_rn_account_cleanup', JSON.stringify({ ownerId: 'u-deleted' }));
  mockInfo.mockResolvedValueOnce(null);
  await resumeDeleteCleanup();
  expect(mockClearLocalAccountData).toHaveBeenCalledWith('u-deleted');
  expect(mockStorage.has('cutit_rn_account_cleanup')).toBe(false);
});

test('retry after confirmed server deletion and failed local cleanup keeps original owner scope even when session is gone', async () => {
  mockInfo.mockResolvedValueOnce(owner);
  mockClearLocalAccountData.mockRejectedValueOnce(new Error('local disk failed'));
  await expect(deleteOwnAccount(owner, 'now')).rejects.toThrow('local disk failed');
  expect(JSON.parse(mockStorage.get('cutit_rn_account_cleanup')!)).toEqual({ ownerId: owner.userId });
  mockInfo.mockResolvedValue(null);
  await deleteOwnAccount(null, 'now');
  expect(mockDeleteAccount).toHaveBeenCalledTimes(1);
  expect(mockClearLocalAccountData).toHaveBeenLastCalledWith(owner.userId);
  expect(mockStorage.has('cutit_rn_account_cleanup')).toBe(false);
});
