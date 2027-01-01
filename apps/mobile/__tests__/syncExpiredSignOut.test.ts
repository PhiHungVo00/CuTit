import type * as Sync from '../src/sync/syncEngine';

const eventA = {
  type: 'attempt.add',
  clientEventId: '33333333-3333-4333-8333-333333333333',
  at: '2026-12-28T00:00:00.000Z',
  attempt: { skill: 'drill', correct: false, at: '2026-12-28T00:00:00.000Z' },
};
const defaultShadow = {
  profile: { onboarded: false, level: 1, goal: null, nativeLang: 'en', dialect: 'north' },
  preferences: { voiceId: 'north', speed: 1, dialect: 'north', correctionLevel: 'gentle', persona: 'tutor', uiLanguage: 'vi' },
  srs: {},
  activity: {},
  consents: [],
  attemptCursor: null,
};
const emptyLearning = () => ({
  srs: {},
  studySecondsByDay: {},
  xpByDay: {} as Record<string, number>,
  attempts: [],
  lessons: {},
  testedOut: {},
  badges: [],
  lessonsDone: 0,
  freezes: 0,
  frozenDays: [] as string[],
});
const savedRec = (owner: string, ownerKind: 'guest' | 'account', extra: Record<string, unknown> = {}) => ({
  owner,
  ownerKind,
  outbox: [],
  shadow: defaultShadow,
  progressShadow: { xpByDay: {}, lessons: {}, testedOut: [], badges: [], scalars: '[0,0,10]' },
  lastSyncAt: null,
  ...extra,
});
const okResponse = (userId: string, accepted: string[] = []) => ({
  accepted,
  duplicates: [],
  snapshot: {
    userId,
    srs: [],
    activity: {},
    xp: { byDay: {} },
    lessons: [],
    achievements: [],
    attempts: [],
    consents: [],
  },
});

const mockGet = jest.fn();
const mockSet = jest.fn();
let mockUser: { userId: string; kind: 'guest' | 'account' } | null = { userId: 'account-a', kind: 'account' };
let mockBlockedReason: 'signed_out' | 'merged_elsewhere' | null = null;
const mockTokenInfo = jest.fn(async () => mockUser);
const mockGetToken = jest.fn(async () => 'guest-token');
const mockGetUserToken = jest.fn(async (owner: { userId: string; kind: 'guest' | 'account' }) => {
  if (mockBlockedReason) throw Object.assign(new Error('signed_out'), { kind: 'unauthorized', code: mockBlockedReason });
  if (mockUser?.userId !== owner.userId || mockUser.kind !== owner.kind) throw new Error('wrong owner');
  return 'bound-token';
});
const mockLogout = jest.fn(async (_everywhere?: boolean) => undefined);
const mockRequest = jest.fn();
const mockLearning = jest.fn(async () => emptyLearning());
const mockResetLearningState = jest.fn(async () => undefined);
const mockClearLocalAccountData = jest.fn(async (_ownerId?: string) => undefined);
const mockClearLocalChatHistory = jest.fn(async (_ownerId?: string) => undefined);
const mockDevice = {
  persona: 'tutor',
  correctionLevel: 'gentle',
  uiLanguage: 'vi',
  voiceConsent: false,
  cameraConsent: false,
  liveConsent: false,
  liveVideoConsent: false,
  dailyGoal: 10,
};
let mockUserChange: ((event: { reason: string; userId: string | null; deletedOwnerId?: string }) => void) | undefined;

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: (...args: unknown[]) => mockGet(...args),
  setItem: (...args: unknown[]) => mockSet(...args),
}));
jest.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
}));
jest.mock('@vietlearning/api-client', () => ({ request: (...args: unknown[]) => mockRequest(...args) }));
jest.mock('@vietlearning/contracts/api', () => ({ SyncResponseSchema: {} }));
jest.mock('../src/auth/accountExport', () => ({ clearAccountExports: jest.fn() }));
jest.mock('../src/auth/ownerDeletionCleanup', () => ({ markOwnerLearningCleanup: async () => undefined }));
jest.mock('../src/auth/localAccountData', () => ({ clearLocalAccountData: (ownerId?: string) => mockClearLocalAccountData(ownerId) }));
jest.mock('../src/chat/historyStore', () => ({ clearLocalChatHistory: (ownerId?: string) => mockClearLocalChatHistory(ownerId) }));
jest.mock('../src/auth/session', () => ({
  session: {
    info: () => mockTokenInfo(),
    blockedReason: () => mockBlockedReason,
    getToken: () => mockGetToken(),
    getUserToken: (owner: { userId: string; kind: 'guest' | 'account' }) => mockGetUserToken(owner),
    logout: (everywhere?: boolean) => mockLogout(everywhere),
    onUserChange: (cb: typeof mockUserChange) => {
      mockUserChange = cb;
      return () => { mockUserChange = undefined; };
    },
  },
}));
jest.mock('../src/audio/playSample', () => {
  const prefs = { dialect: 'north', voiceId: 'north', speed: 1 };
  return {
    getSpeechPreferences: async () => prefs,
    getCachedSpeechPreferences: () => prefs,
    setSpeechPreferences: () => undefined,
    subscribeSpeechPreferences: () => () => undefined,
  };
});
jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => mockDevice,
  readDeviceSettings: async () => mockDevice,
  applySyncedDeviceSettings: async () => undefined,
  subscribeDeviceSettingsChanges: () => () => undefined,
}));
jest.mock('../src/lesson/learningStore', () => ({
  subscribeLearningChanges: () => () => undefined,
  retryLearningSave: async () => undefined,
  resetLearningState: () => mockResetLearningState(),
  applySyncedLearningState: async (updater: (s: object) => object) => {
    const next = updater(await mockLearning());
    mockLearning.mockResolvedValue(next as ReturnType<typeof emptyLearning>);
    return next;
  },
  waitForLearningHydration: () => mockLearning(),
  settleOwnedFreezes: async () => 0,
}));

function loadSync(): typeof Sync {
  let instance!: typeof Sync;
  jest.isolateModules(() => {
    instance = require('../src/sync/syncEngine');
  });
  return instance;
}

const lastRecord = () => JSON.parse(mockSet.mock.calls.at(-1)?.[1]);
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

let activeSync: typeof Sync | undefined;

beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { userId: 'account-a', kind: 'account' };
  mockBlockedReason = null;
  mockTokenInfo.mockImplementation(async () => mockUser);
  mockLearning.mockResolvedValue(emptyLearning());
  mockGet.mockResolvedValue(JSON.stringify(savedRec('account-a', 'account')));
  mockSet.mockResolvedValue(undefined);
  mockRequest.mockImplementation(async (_path, options) => {
    await options.getToken();
    return okResponse(mockUser!.userId, options.body.events.map((e: { clientEventId: string }) => e.clientEventId));
  });
  activeSync = undefined;
});

afterEach(() => {
  activeSync?.stopAccountSync();
  activeSync = undefined;
});

test('re-logging in via signInKeepingLocal cancels a pending sign-out so flush does not log the user out', async () => {
  const sync = loadSync();
  activeSync = sync;
  // Còn mục chưa đồng bộ thì đăng xuất mới phải chờ (như lỗi gặp trên máy).
  mockGet.mockResolvedValue(JSON.stringify(savedRec('account-a', 'account', { outbox: [eventA] })));
  mockBlockedReason = 'signed_out';
  const stop = sync.startAccountSync();
  await tick();

  mockBlockedReason = 'signed_out';
  await expect(sync.requestSignOut(false)).resolves.toBe(false);
  expect(sync.getSyncStatus().signOutPending).toBe(true);
  expect(lastRecord().signOut).toEqual({ userId: 'account-a', everywhere: false });

  await sync.signInKeepingLocal(async () => {
    mockBlockedReason = null;
    mockUser = { userId: 'account-a', kind: 'account' };
    mockUserChange?.({ reason: 'signed-in', userId: 'account-a' });
    return { userId: 'account-a' };
  });

  expect(sync.getSyncStatus().signOutPending).toBe(false);
  await expect(sync.flush({ pull: true })).resolves.toBe(true);
  await tick();
  expect(mockLogout).not.toHaveBeenCalled();
  expect(mockResetLearningState).not.toHaveBeenCalled();
  expect(lastRecord().signOut).toBeUndefined();
  stop();
});

test('signed-in event cancels pending sign-out even before initial storage load finishes', async () => {
  let finishRead!: (raw: string | null) => void;
  mockGet.mockReturnValueOnce(new Promise(resolve => { finishRead = resolve; }));

  const sync = loadSync();
  activeSync = sync;
  const stop = sync.startAccountSync();
  mockUserChange?.({ reason: 'signed-in', userId: 'account-a' });
  finishRead(JSON.stringify(savedRec('account-a', 'account', { signOut: { userId: 'account-a', everywhere: true } })));
  await tick();
  await tick();

  expect(sync.getSyncStatus().signOutPending).toBe(false);
  await expect(sync.flush({ pull: true })).resolves.toBe(true);
  await tick();
  expect(mockLogout).not.toHaveBeenCalled();
  expect(mockResetLearningState).not.toHaveBeenCalled();
  stop();
});

test('finishRestoredSignIn cancels pending sign-out for the restored user', async () => {
  mockGet.mockResolvedValueOnce(
    JSON.stringify(savedRec('account-a', 'account', { signOut: { userId: 'account-a', everywhere: false } })),
  );
  const sync = loadSync();
  activeSync = sync;

  await sync.finishRestoredSignIn();
  expect(sync.getSyncStatus().signOutPending).toBe(false);
  expect(mockLogout).not.toHaveBeenCalled();
  expect(lastRecord().signOut).toBeUndefined();
});

test('blocked guest with local progress still requires needsLocalChoice before switching accounts', async () => {
  mockUser = { userId: 'guest-a', kind: 'guest' };
  mockBlockedReason = 'signed_out';
  mockGet.mockResolvedValueOnce(JSON.stringify(savedRec('guest-a', 'guest', { outbox: [eventA] })));
  mockLearning.mockResolvedValue({ ...emptyLearning(), xpByDay: { '2026-12-28': 20 } });

  const sync = loadSync();
  activeSync = sync;
  await expect(sync.needsLocalChoice()).resolves.toBe(true);
});

test('signing into a different account from a blocked real account never mixes or loses old unsynced events', async () => {
  mockUser = { userId: 'account-a', kind: 'account' };
  mockBlockedReason = 'signed_out';
  mockGet.mockResolvedValueOnce(JSON.stringify(savedRec('account-a', 'account', { outbox: [eventA] })));

  const sync = loadSync();
  activeSync = sync;
  const stop = sync.startAccountSync();
  await tick();
  mockRequest.mockClear();

  await sync.signInKeepingLocal(async () => {
    mockBlockedReason = null;
    mockUser = { userId: 'account-b', kind: 'account' };
    mockUserChange?.({ reason: 'signed-in', userId: 'account-b' });
    return { userId: 'account-b' };
  });
  await tick();
  await expect(sync.flush({ pull: true })).resolves.toBe(false);

  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockResetLearningState).not.toHaveBeenCalled();
  expect(lastRecord()).toMatchObject({
    owner: 'account-a',
    ownerConflict: true,
    outbox: [eventA],
  });
  expect(sync.getSyncStatus()).toMatchObject({ pending: 1, error: 'sync-owner' });
  stop();
});
