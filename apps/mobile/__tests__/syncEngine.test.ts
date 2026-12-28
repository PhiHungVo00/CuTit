import type * as Sync from '../src/sync/syncEngine';

const key = 'cutit_rn_sync_v1';
const mockGet = jest.fn();
const mockSet = jest.fn();
const mockTokenInfo = jest.fn(async () => ({ userId: 'test' }));
const mockGetToken = jest.fn(async () => 'guest-token');
const mockResetLearningState = jest.fn(async () => undefined);
const mockApplySyncedLearningState = jest.fn(async (updater: (s: object) => object) => updater({
  srs: {}, studySecondsByDay: {}, xpByDay: {}, attempts: [],
  lessons: {}, testedOut: {}, badges: [], lessonsDone: 0, freezes: 0,
}));
const mockRequest = jest.fn();
const mockLogout = jest.fn();
const mockClearLocalAccountData = jest.fn(async (_ownerId?: string) => undefined);
let mockUserChange: ((event: { reason: string; userId: string | null }) => void) | undefined;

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
jest.mock('../src/auth/localAccountData', () => ({ clearLocalAccountData: (ownerId?: string) => mockClearLocalAccountData(ownerId) }));
jest.mock('../src/auth/session', () => ({
  session: {
    info: () => mockTokenInfo(),
    getToken: () => mockGetToken(),
    logout: (everywhere: boolean) => mockLogout(everywhere),
    onUserChange: (cb: typeof mockUserChange) => { mockUserChange = cb; return () => { mockUserChange = undefined; }; },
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
jest.mock('../src/more/deviceSettings', () => {
  const settings = { persona: 'tutor', correctionLevel: 'gentle', uiLanguage: 'vi' };
  return {
    getDeviceSettings: () => settings,
    readDeviceSettings: async () => settings,
    applySyncedDeviceSettings: async () => undefined,
    subscribeDeviceSettingsChanges: () => () => undefined,
  };
});
jest.mock('../src/lesson/learningStore', () => ({
  subscribeLearningChanges: () => () => undefined,
  retryLearningSave: async () => undefined,
  resetLearningState: () => mockResetLearningState(),
  applySyncedLearningState: (updater: (s: object) => object) => mockApplySyncedLearningState(updater),
  waitForLearningHydration: async () => ({
    srs: {}, studySecondsByDay: {}, xpByDay: {}, attempts: [],
    lessons: {}, testedOut: {}, badges: [], lessonsDone: 0, freezes: 0,
  }),
}));

function loadSync(): typeof Sync {
  let instance!: typeof Sync;
  jest.isolateModules(() => { instance = require('../src/sync/syncEngine'); });
  return instance;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockResolvedValue(null);
  mockSet.mockResolvedValue(undefined);
  mockTokenInfo.mockResolvedValue({ userId: 'test' });
  mockGetToken.mockResolvedValue('guest-token');
  mockResetLearningState.mockResolvedValue(undefined);
  mockRequest.mockResolvedValue({ accepted: [], duplicates: [] });
});

test('keeps unreadable outbox intact and exposes the storage error', async () => {
  mockGet.mockResolvedValueOnce('{invalid');
  const sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(false);
  expect(sync.getSyncStatus()).toMatchObject({ ready: false, error: 'storage-read' });
  expect(mockSet).not.toHaveBeenCalled();
  expect(mockRequest).not.toHaveBeenCalled();
});

test('keeps events when the server acknowledges nothing and ends the flush', async () => {
  const sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(false);
  expect(mockRequest).toHaveBeenCalledTimes(1);
  const lastWrite = mockSet.mock.calls.at(-1);
  expect(lastWrite?.[0]).toBe(key);
  expect(JSON.parse(lastWrite?.[1]).outbox).toEqual(mockRequest.mock.calls[0][1].body.events);
  expect(sync.getSyncStatus().pending).toBeGreaterThan(0);
});

test('stopping while storage loads prevents a late startup flush', async () => {
  let finishRead!: (raw: string | null) => void;
  mockGet.mockReturnValueOnce(new Promise(resolve => { finishRead = resolve; }));
  const sync = loadSync();
  const stop = sync.startAccountSync();
  stop();
  finishRead(null);
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(mockTokenInfo).not.toHaveBeenCalled();
  expect(mockRequest).not.toHaveBeenCalled();
});

test('quarantines a repeatedly unacked batch without deleting it so later events and pull proceed', async () => {
  const makeEvent = (n: number) => ({
    type: 'xp.add',
    clientEventId: `evt-${n}`,
    at: '2026-12-26T00:00:00.000Z',
    source: 'path',
    amount: 10,
    day: '2026-12-26',
  });
  const firstBatch = Array.from({ length: 200 }, (_, i) => makeEvent(i));
  const secondBatch = [makeEvent(200)];
  const stored = {
    owner: 'test',
    outbox: [...firstBatch, ...secondBatch],
    shadow: {
      profile: { onboarded: false, level: 1, goal: null, nativeLang: 'en', dialect: 'north' },
      preferences: { voiceId: 'north', speed: 1, dialect: 'north', correctionLevel: 'gentle', persona: 'tutor', uiLanguage: 'vi' },
      srs: {},
      activity: {},
      consents: [],
      attemptCursor: null,
    },
    progressShadow: { xpByDay: {}, lessons: {}, testedOut: [], badges: [], scalars: '[0,0,10]' },
    lastSyncAt: null,
  };
  mockGet.mockResolvedValueOnce(JSON.stringify(stored));
  const snapshot = {
    userId: 'test',
    srs: [],
    activity: {},
    xp: { byDay: { '2026-12-26': 50 } },
    lessons: [],
    achievements: [],
    attempts: [],
    consents: [],
  };
  mockRequest
    .mockResolvedValueOnce({ accepted: [], duplicates: [], snapshot })
    .mockResolvedValueOnce({ accepted: [], duplicates: [], snapshot })
    .mockResolvedValueOnce({ accepted: [], duplicates: [], snapshot })
    .mockResolvedValueOnce({ accepted: ['evt-200'], duplicates: [], snapshot });

  const sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(false);
  await expect(sync.flush({ pull: true })).resolves.toBe(false);
  await expect(sync.flush({ pull: true })).resolves.toBe(true);

  expect(mockRequest).toHaveBeenCalledTimes(4);
  expect(mockRequest.mock.calls[3][1].body.events.map((e: { clientEventId: string }) => e.clientEventId)).toEqual(['evt-200']);
  expect(mockApplySyncedLearningState).toHaveBeenCalledTimes(1);
  const lastWrite = JSON.parse(mockSet.mock.calls.at(-1)?.[1]);
  expect(lastWrite.outbox).toEqual([]);
  expect(lastWrite.failedEvents.map((e: { clientEventId: string }) => e.clientEventId)).toEqual(
    firstBatch.map(e => e.clientEventId),
  );
  expect(sync.getSyncStatus()).toMatchObject({ pending: 0, failed: 200, error: 'sync-unacked' });
});

test('resetLocalSync does not write old state back when reset fails', async () => {
  const sync = loadSync();
  await sync.flush({ pull: false });
  mockSet.mockClear();
  mockResetLearningState.mockRejectedValueOnce(new Error('disk full'));
  await expect(sync.resetLocalSync()).rejects.toThrow('disk full');
  // Chỉ được ghi trạng thái đã làm mới, không ghi ngược hàng đợi cũ.
  for (const call of mockSet.mock.calls) expect(JSON.parse(call[1]).outbox).toEqual([]);

  mockSet.mockClear();
  const deleteAccount = jest.fn().mockRejectedValueOnce(new Error('network error'));
  await expect(sync.resetLocalSync(deleteAccount)).rejects.toThrow('network error');
  expect(mockSet).not.toHaveBeenCalled();
});

test('does not treat a session read error as signed out', async () => {
  mockTokenInfo.mockRejectedValue(Object.assign(new Error('keystore locked'), { code: 'E_SECURE_STORAGE' }));
  const sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(false);
  expect(sync.getSyncStatus()).toMatchObject({ error: 'session-read' });
  expect(mockRequest).not.toHaveBeenCalled();

  await expect(sync.syncNow()).rejects.toThrow('keystore locked');
  expect(mockGetToken).not.toHaveBeenCalled();
  expect(sync.getSyncStatus()).toMatchObject({ error: 'session-read' });
});

test('exposes session-reset without calling getToken', async () => {
  mockTokenInfo.mockRejectedValue(Object.assign(new Error('reset'), { code: 'E_SECURE_STORAGE_RESET' }));
  const sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(false);
  expect(sync.getSyncStatus()).toMatchObject({ error: 'session-reset' });
  await expect(sync.syncNow()).rejects.toThrow('reset');
  expect(mockGetToken).not.toHaveBeenCalled();
});

test('deletion preserves local data if the server fails, then wipes learning and sync when retried', async () => {
  const sync = loadSync();
  const clearDeviceData = jest.fn();
  const removeOnServer = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
  await sync.flush({ pull: true });
  const originalPending = sync.getSyncStatus().pending;

  await expect(sync.resetLocalSync(removeOnServer, clearDeviceData)).rejects.toThrow('offline');
  expect(sync.getSyncStatus().pending).toBe(originalPending);
  expect(mockResetLearningState).not.toHaveBeenCalled();
  expect(clearDeviceData).not.toHaveBeenCalled();

  await expect(sync.resetLocalSync(removeOnServer, clearDeviceData)).resolves.toBeUndefined();
  expect(mockResetLearningState).toHaveBeenCalledTimes(1);
  expect(clearDeviceData).toHaveBeenCalledTimes(1);
  expect(JSON.parse(mockSet.mock.calls.at(-1)?.[1]).outbox).toEqual([]);
  expect(sync.getSyncStatus().pending).toBe(0);
});
test('an offline sign-out keeps learning and allows the pending request to be canceled', async () => {
  const sync = loadSync();
  mockLogout.mockRejectedValueOnce(Object.assign(new Error('offline'), { kind: 'offline' }));
  // A first successful pull establishes the default shadow without losing any events.
  mockGet.mockResolvedValueOnce(JSON.stringify({
    owner: 'test', outbox: [],
    shadow: { preferences: { voiceId: 'north', speed: 1, dialect: 'north', correctionLevel: 'gentle', persona: 'tutor', uiLanguage: 'vi' } },
  }));
  await expect(sync.requestSignOut(true)).resolves.toBe(false);
  expect(mockLogout).toHaveBeenCalledWith(true);
  expect(sync.getSyncStatus().signOutPending).toBe(true);
  expect(mockResetLearningState).not.toHaveBeenCalled();
  await sync.cancelSignOut();
  expect(sync.getSyncStatus().signOutPending).toBe(false);
});

test('applySnapshot preserves knownAt, toneWeek, and local badge seen flags while marking server achievements seen', async () => {
  const existingState = {
    srs: {},
    studySecondsByDay: {},
    xpByDay: {},
    attempts: [],
    lessons: {},
    testedOut: {},
    badges: ['testout'],
    badgeMeta: {
      testout: { at: '2026-12-25T00:00:00.000Z', seen: false },
    },
    knownAt: { w1: '2026-12-20' },
    toneWeek: { week: '2026-12-21', base: { hoi: { n: 2, sum: 120 } } },
    lessonsDone: 0,
    freezes: 0,
  };
  let mergedResult: Record<string, unknown> | undefined;
  mockApplySyncedLearningState.mockImplementationOnce(async updater => {
    mergedResult = updater(existingState) as unknown as Record<string, unknown>;
    return mergedResult;
  });
  mockGet.mockResolvedValueOnce(JSON.stringify({
    owner: 'test',
    outbox: [],
    shadow: {
      profile: { onboarded: false, level: 1, goal: null, nativeLang: 'en', dialect: 'north' },
      preferences: { voiceId: 'north', speed: 1, dialect: 'north', correctionLevel: 'gentle', persona: 'tutor', uiLanguage: 'vi' },
      srs: {},
      activity: {},
      consents: [],
      attemptCursor: null,
    },
    progressShadow: { xpByDay: {}, lessons: {}, testedOut: [], badges: ['testout'], scalars: '[0,0,10]' },
    lastSyncAt: null,
  }));
  mockRequest.mockResolvedValueOnce({
    accepted: [],
    duplicates: [],
    snapshot: {
      userId: 'test',
      srs: [],
      activity: {},
      xp: { byDay: {} },
      lessons: [],
      achievements: [
        { key: 'testout', earnedAt: '2026-12-24T00:00:00.000Z' },
        { key: 'roleplay', earnedAt: '2026-12-23T00:00:00.000Z' },
      ],
      attempts: [],
      consents: [],
    },
  });

  const sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(true);
  expect(mergedResult?.knownAt).toEqual({ w1: '2026-12-20' });
  expect(mergedResult?.toneWeek).toEqual({ week: '2026-12-21', base: { hoi: { n: 2, sum: 120 } } });
  expect(mergedResult?.badgeMeta).toEqual({
    testout: { at: '2026-12-25T00:00:00.000Z', seen: false },
    roleplay: { at: '2026-12-23T00:00:00.000Z', seen: true },
  });
});

test('normal logout cleans precisely the authenticated owner; keep-local logout does not clear archive', async () => {
  const sync = loadSync();
  mockLogout.mockResolvedValue(undefined);
  mockGet.mockResolvedValueOnce(JSON.stringify({
    owner: 'test', outbox: [],
    shadow: { preferences: { voiceId: 'north', speed: 1, dialect: 'north', correctionLevel: 'gentle', persona: 'tutor', uiLanguage: 'vi' } },
  }));
  await expect(sync.requestSignOut(false)).resolves.toBe(true);
  expect(mockClearLocalAccountData).toHaveBeenCalledWith('test');
  mockClearLocalAccountData.mockClear();
  await sync.signOutKeepLocal();
  expect(mockClearLocalAccountData).not.toHaveBeenCalled();
});

test('remote account deletion clears only last confirmed owner, not an old cached sync owner', async () => {
  const sync = loadSync();
  const stop = sync.startAccountSync();
  try {
    mockUserChange?.({ reason: 'signed-in', userId: 'new-owner' });
    mockUserChange?.({ reason: 'remote-deleted', userId: null });
    for (let i = 0; i < 20 && !mockClearLocalAccountData.mock.calls.length; i++) await new Promise<void>(r => setTimeout(r, 0));
    expect(mockClearLocalAccountData).toHaveBeenCalledWith('new-owner');
  } finally { stop(); }
});
