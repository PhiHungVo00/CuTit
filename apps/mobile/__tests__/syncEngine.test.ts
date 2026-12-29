import type * as Sync from '../src/sync/syncEngine';
import type { PendingFreezeSpend } from '../src/lesson/learningStore';
import type { ConsentAuthority, ConsentIntent } from '../src/sync/consentProvenance';

const key = 'cutit_rn_sync_v1';
const mockGet = jest.fn();
const mockSet = jest.fn();
const mockTokenInfo = jest.fn<Promise<{ userId: string; kind: 'guest' | 'account' } | null>, []>(async () => ({ userId: 'test', kind: 'guest' }));
const mockGetToken = jest.fn(async () => 'guest-token');
const mockGetUserToken = jest.fn(async (owner: { userId: string; kind: 'guest' | 'account' }, _rejected?: string) => {
  const current = await mockTokenInfo();
  if (current?.userId !== owner.userId || current.kind !== owner.kind) throw new Error('wrong owner');
  return 'bound-token';
});
const emptyLearning = () => ({
  srs: {}, studySecondsByDay: {}, xpByDay: {}, attempts: [], lessons: {},
  testedOut: {}, badges: [], lessonsDone: 0, freezes: 0, frozenDays: [] as string[],
  pendingFreezeSpends: undefined as PendingFreezeSpend[] | undefined,
  lessonsByDay: {} as Record<string, number> | undefined, lessonsByDaySince: undefined as string | undefined,
  lessonQuestDay: undefined as string | undefined, reviewedQuestDay: undefined as string | undefined,
  advancedQuestDay: undefined as string | undefined,
});
const mockLearning = jest.fn<Promise<ReturnType<typeof emptyLearning>>, []>(async () => emptyLearning());
const mockResetLearningState = jest.fn(async () => undefined);
// Reflect the actual store semantics: subsequent hydrated reads see the applied
// snapshot. Otherwise a mock that returns old state appears to be a new local mutation.
const applyMockLearning = async (updater: (s: object) => object) => {
  const next = updater(await mockLearning()) as ReturnType<typeof emptyLearning>;
  mockLearning.mockResolvedValue(next);
  return next;
};
const mockApplySyncedLearningState = jest.fn<Promise<object>, [(s: object) => object]>(applyMockLearning);
const mockSettleOwnedFreezes = jest.fn<Promise<number>, [string, () => boolean, () => string, Date]>(async () => 0);
const mockRequest = jest.fn();
const freshConsentDevice = () => ({ persona: 'tutor', correctionLevel: 'gentle', uiLanguage: 'vi',
  voiceConsent: false, cameraConsent: false, liveConsent: false, liveVideoConsent: false, dailyGoal: 10 });
let mockConsentDevice = freshConsentDevice();
let mockConsentIntents: ConsentIntent[] = [];
let mockConsentAuthority: ConsentAuthority | undefined;
const mockRetireConsent = jest.fn(async (ownerId: string, ids: ReadonlySet<string>) => {
  mockConsentIntents = mockConsentIntents.filter(intent => intent.ownerId !== ownerId || !ids.has(intent.event.clientEventId));
});

const mockConsentApply = jest.fn(async (patch: Partial<ReturnType<typeof freshConsentDevice>>) => {
  mockConsentDevice = { ...mockConsentDevice, ...patch };
});
const mockLogout = jest.fn();
const mockClearLocalAccountData = jest.fn(async (_ownerId?: string) => undefined);
const mockClearLocalChatHistory = jest.fn(async (_ownerId?: string) => undefined);
let mockUserChange: ((event: { reason: string; userId: string | null; deletedOwnerId?:string }) => void) | undefined;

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
jest.mock('../src/auth/ownerDeletionCleanup',()=>({markOwnerLearningCleanup:async()=>{}}));
jest.mock('../src/auth/localAccountData', () => ({ clearLocalAccountData: (ownerId?: string) => mockClearLocalAccountData(ownerId) }));
jest.mock('../src/chat/historyStore', () => ({ clearLocalChatHistory: (ownerId?: string) => mockClearLocalChatHistory(ownerId) }));
jest.mock('../src/auth/session', () => ({
  session: {
    info: () => mockTokenInfo(),
    getToken: () => mockGetToken(),
    getUserToken: (owner: { userId: string; kind: 'guest' | 'account' }, rejected?: string) => mockGetUserToken(owner, rejected),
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
jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => mockConsentDevice,
  readDeviceSettings: async () => mockConsentDevice,
  getDurableConsentIntents: () => mockConsentIntents,
  registerConsentAuthority: (authority: ConsentAuthority) => { mockConsentAuthority = authority; },
  retireDurableConsentIntents: (ownerId: string, ids: ReadonlySet<string>) => mockRetireConsent(ownerId,ids),

  applySyncedDeviceSettings: (patch: Partial<ReturnType<typeof freshConsentDevice>>) => mockConsentApply(patch),
  subscribeDeviceSettingsChanges: () => () => undefined,
}));
jest.mock('../src/lesson/learningStore', () => ({
  subscribeLearningChanges: () => () => undefined,
  retryLearningSave: async () => undefined,
  resetLearningState: () => mockResetLearningState(),
  applySyncedLearningState: (updater: (s: object) => object) => mockApplySyncedLearningState(updater),
  waitForLearningHydration: () => mockLearning(),
  settleOwnedFreezes: (owner:string, guard:()=>boolean, id:()=>string, now:Date) => mockSettleOwnedFreezes(owner,guard,id,now),
}));

function loadSync(): typeof Sync {
  let instance!: typeof Sync;
  jest.isolateModules(() => { instance = require('../src/sync/syncEngine'); });
  return instance;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockConsentDevice = freshConsentDevice();
  mockConsentIntents = [];
  mockConsentAuthority = undefined;
  mockRetireConsent.mockReset().mockImplementation(async (ownerId, ids) => {
    mockConsentIntents = mockConsentIntents.filter(intent => intent.ownerId !== ownerId || !ids.has(intent.event.clientEventId));
  });

  // Default fixture models actual read-after-write durability; individual error tests still override it.
  const disk=new Map<string,string>();
  mockGet.mockImplementation(async(k:string)=>disk.get(k)??null);
  mockSet.mockImplementation(async(k:string,v:string)=>{disk.set(k,v);});
  mockTokenInfo.mockResolvedValue({ userId: 'test', kind: 'guest' });
  mockLearning.mockResolvedValue(emptyLearning());
  mockApplySyncedLearningState.mockImplementation(applyMockLearning);
  mockSettleOwnedFreezes.mockReset().mockResolvedValue(0);
  mockGetUserToken.mockImplementation(async (owner) => {
    const current = await mockTokenInfo();
    if (current?.userId !== owner.userId || current.kind !== owner.kind) throw new Error('wrong owner');
    return 'bound-token';
  });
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
    mockUserChange?.({ reason: 'remote-deleted', userId: null, deletedOwnerId:'new-owner' });
    for (let i = 0; i < 20 && !mockClearLocalChatHistory.mock.calls.length; i++) await new Promise<void>(r => setTimeout(r, 0));
    expect(mockClearLocalChatHistory).toHaveBeenCalledWith('new-owner');
    expect(mockClearLocalAccountData).not.toHaveBeenCalled();
  } finally { stop(); }
});

const originalEvent = {
  type: 'attempt.add',
  clientEventId: '33333333-3333-4333-8333-333333333333',
  at: '2026-12-28T00:00:00.000Z',
  attempt: { skill: 'drill', correct: false, at: '2026-12-28T00:00:00.000Z' },
};
const savedOwner = (owner: string | null, outbox: unknown[] = [originalEvent]) => ({
  owner, outbox, shadow: {
    profile: { onboarded: false, level: 1, goal: null, nativeLang: 'en', dialect: 'north' },
    preferences: { voiceId: 'north', speed: 1, dialect: 'north', correctionLevel: 'gentle', persona: 'tutor', uiLanguage: 'vi' },
    srs: {}, activity: {}, consents: [], attemptCursor: null,
  },
  progressShadow: { xpByDay: {}, lessons: {}, testedOut: [], badges: [], scalars: '[0,0,10]' },
  lastSyncAt: null,
});
const responseFor = (owner: string, accepted: string[] = [originalEvent.clientEventId]) => ({
  accepted, duplicates: [], snapshot: {
    userId: owner, srs: [], activity: {}, xp: { byDay: {} }, lessons: [],
    achievements: [], attempts: [], consents: [],
  },
});
type SyncRequest = {
  body: { events: unknown[] };
  getToken: (rejected?: string) => Promise<string>;
};
const lastRecord = () => JSON.parse(mockSet.mock.calls.at(-1)?.[1]);

test('an old owner queue never uses a new owner token; the old owner can retry the same UUID once', async () => {
  mockGet.mockResolvedValueOnce(JSON.stringify(savedOwner('owner-a')));
  mockTokenInfo.mockResolvedValue({ userId: 'owner-b', kind: 'account' });
  const sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(false);
  expect(sync.getSyncStatus()).toMatchObject({ pending: 1, error: 'sync-owner' });
  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockGetUserToken).not.toHaveBeenCalled();
  expect(lastRecord()).toMatchObject({ ...savedOwner('owner-a'), ownerConflict: true });
  mockTokenInfo.mockResolvedValue({ userId: 'owner-a', kind: 'account' });
  mockRequest.mockImplementationOnce(async (_url, options: SyncRequest) => {
    await expect(options.getToken()).resolves.toBe('bound-token');
    expect(options.body.events).toEqual([originalEvent]);
    return responseFor('owner-a');
  });
  await expect(sync.flush({ pull: true })).resolves.toBe(true);
  expect(mockGetUserToken).toHaveBeenCalledWith({ userId: 'owner-a', kind: 'account' }, undefined);
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(lastRecord()).toMatchObject({ owner: 'owner-a', outbox: [] });
});

test('a 401 retry cannot get the next owners token', async () => {
  mockGet.mockResolvedValueOnce(JSON.stringify(savedOwner('owner-a')));
  mockTokenInfo.mockResolvedValue({ userId: 'owner-a', kind: 'account' });
  mockRequest.mockImplementationOnce(async (_url, options: SyncRequest) => {
    await options.getToken();
    mockTokenInfo.mockResolvedValue({ userId: 'owner-b', kind: 'guest' });
    await options.getToken('old-token');
    throw new Error('retry should never send');
  });
  const sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(false);
  expect(mockGetUserToken).toHaveBeenCalledTimes(1);
  expect(mockGetToken).not.toHaveBeenCalled();
  expect(mockApplySyncedLearningState).not.toHaveBeenCalled();
  expect(lastRecord()).toMatchObject({ owner: 'owner-a', outbox: [originalEvent] });
  expect(sync.getSyncStatus()).toMatchObject({ pending: 1, error: 'sync-owner' });
});

test('same owner refresh retry stays bound even when the token is rejected', async () => {
  mockGet.mockResolvedValueOnce(JSON.stringify(savedOwner('owner-a')));
  mockTokenInfo.mockResolvedValue({ userId: 'owner-a', kind: 'account' });
  mockRequest.mockImplementationOnce(async (_url, options: SyncRequest) => {
    await options.getToken();
    await options.getToken('old-token');
    return responseFor('owner-a');
  });
  const sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(true);
  expect(mockGetUserToken).toHaveBeenNthCalledWith(2, { userId: 'owner-a', kind: 'account' }, 'old-token');
  expect(lastRecord().outbox).toEqual([]);
});

test('a late successful response for the prior owner cannot acknowledge or apply the old queue', async () => {
  mockGet.mockResolvedValueOnce(JSON.stringify(savedOwner('owner-a')));
  mockTokenInfo.mockResolvedValue({ userId: 'owner-a', kind: 'account' });
  mockRequest.mockImplementationOnce(async (_url, options: SyncRequest) => {
    await options.getToken();
    mockTokenInfo.mockResolvedValue({ userId: 'owner-b', kind: 'account' });
    return responseFor('owner-a');
  });
  const sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(false);
  expect(mockApplySyncedLearningState).not.toHaveBeenCalled();
  expect(lastRecord()).toMatchObject({ owner: 'owner-a', outbox: [originalEvent] });
});

test('an unexpected server snapshot owner is rejected before acknowledgment', async () => {
  mockGet.mockResolvedValueOnce(JSON.stringify(savedOwner('owner-a')));
  mockTokenInfo.mockResolvedValue({ userId: 'owner-a', kind: 'guest' });
  mockRequest.mockResolvedValueOnce(responseFor('owner-b'));
  const sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(false);
  expect(mockApplySyncedLearningState).not.toHaveBeenCalled();
  expect(lastRecord()).toMatchObject({ owner: 'owner-a', outbox: [originalEvent] });
});

test('an unattributed legacy queue cannot create a guest or bind to an existing account', async () => {
  mockGet.mockResolvedValueOnce(JSON.stringify(savedOwner(null)));
  mockTokenInfo.mockResolvedValue(null);
  const sync = loadSync();
  await expect(sync.syncNow()).resolves.toBe(false);
  expect(mockGetToken).not.toHaveBeenCalled();
  mockTokenInfo.mockResolvedValue({ userId: 'owner-b', kind: 'guest' });
  await expect(sync.flush({ pull: true })).resolves.toBe(false);
  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockSet).not.toHaveBeenCalled();
  expect(sync.getSyncStatus()).toMatchObject({ pending: 1, error: 'sync-owner' });
});

test('explicit account replacement binds the selected destination before its pull', async () => {
  mockGet.mockResolvedValueOnce(JSON.stringify(savedOwner('owner-a', [])));
  mockTokenInfo.mockResolvedValue({ userId: 'owner-a', kind: 'guest' });
  mockRequest.mockImplementationOnce(async (_url, options: SyncRequest) => {
    expect(options.body.events).toEqual([]);
    await options.getToken();
    expect(lastRecord()).toMatchObject({ owner: 'owner-b', replacePending: true });
    return responseFor('owner-b', []);
  });
  const sync = loadSync();
  await sync.pullAndReplace(async () => {
    mockTokenInfo.mockResolvedValue({ userId: 'owner-b', kind: 'account' });
  });
  expect(mockGetUserToken).toHaveBeenCalledWith({ userId: 'owner-b', kind: 'account' }, undefined);
  expect(lastRecord()).toMatchObject({ owner: 'owner-b', replacePending: false, outbox: [] });
});

test('a verified empty installation may keep offline study then bind only a newly created guest', async () => {
  mockTokenInfo.mockResolvedValue(null);
  const sync = loadSync();
  await expect(sync.flush()).resolves.toBe(true);
  expect(lastRecord()).toMatchObject({ owner: null, freshUnowned: true });
  expect(mockRequest).not.toHaveBeenCalled();
  mockLearning.mockResolvedValue({ ...emptyLearning(), xpByDay: { '2026-12-28': 10 } });
  expect(mockRequest).not.toHaveBeenCalled();
  mockTokenInfo.mockResolvedValue(null);
  mockGetToken.mockImplementationOnce(async () => {
    mockTokenInfo.mockResolvedValue({ userId: 'new-guest', kind: 'guest' });
    mockUserChange?.({ reason: 'guest', userId: 'new-guest' });
    return 'guest-token';
  });
  mockRequest.mockImplementationOnce(async (_url, options: SyncRequest) => {
    await options.getToken();
    const events = options.body.events as { clientEventId: string; type: string; amount?: number }[];
    expect(events.filter(e => e.type === 'xp.add')).toMatchObject([{ amount: 10 }]);
    return responseFor('new-guest', events.map(e => e.clientEventId));
  });
  await expect(sync.syncNow()).resolves.toBe(true);
  expect(lastRecord()).toMatchObject({ owner: 'new-guest', outbox: [] });
});


test('remote deletion of B preserves A learning/outbox/shadow and cleans only B chat archive', async () => {
  const original = savedOwner('owner-a');
  mockGet.mockResolvedValue(JSON.stringify(original));
  mockTokenInfo.mockResolvedValue({ userId: 'owner-b', kind: 'account' });
  const sync = loadSync();
  const stop = sync.startAccountSync();
  try {
    for (let i = 0; i < 20 && !sync.getSyncStatus().ready; i++) await new Promise<void>(r => setTimeout(r, 0));
    for (let i = 0; i < 20 && sync.getSyncStatus().error !== 'sync-owner'; i++) await new Promise<void>(r => setTimeout(r, 0));
    mockUserChange?.({ reason: 'signed-in', userId: 'owner-b' });
    mockTokenInfo.mockResolvedValue(null);
    mockUserChange?.({ reason: 'remote-deleted', userId: null, deletedOwnerId:'owner-b' });
    for (let i = 0; i < 20 && !mockClearLocalChatHistory.mock.calls.length; i++) await new Promise<void>(r => setTimeout(r, 0));
    expect(mockClearLocalChatHistory).toHaveBeenCalledWith('owner-b');
    expect(mockClearLocalAccountData).not.toHaveBeenCalled();
    expect(mockResetLearningState).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
    expect(lastRecord()).toMatchObject({ ...original, ownerConflict: true });
    expect(sync.getSyncStatus()).toMatchObject({ pending: 1 });
  } finally { stop(); }
});

test('remote deletion of the actual learning owner still clears owned learning and archive', async () => {
  mockGet.mockResolvedValue(JSON.stringify(savedOwner('owner-a')));
  mockTokenInfo.mockResolvedValue({ userId: 'owner-a', kind: 'account' });
  // Hold the startup pull before the delete event.
  mockRequest.mockResolvedValue({ accepted: [], duplicates: [] });
  const sync = loadSync();
  const stop = sync.startAccountSync();
  try {
    for (let i = 0; i < 20 && !sync.getSyncStatus().ready; i++) await new Promise<void>(r => setTimeout(r, 0));
    mockUserChange?.({ reason: 'signed-in', userId: 'owner-a' });
    mockTokenInfo.mockResolvedValue(null);
    mockUserChange?.({ reason: 'remote-deleted', userId: null, deletedOwnerId:'owner-a' });
    for (let i = 0; i < 20 && !mockClearLocalAccountData.mock.calls.length; i++) await new Promise<void>(r => setTimeout(r, 0));
    expect(mockClearLocalAccountData).toHaveBeenCalledWith('owner-a');
    expect(mockResetLearningState).toHaveBeenCalled();
    expect(mockClearLocalChatHistory).not.toHaveBeenCalled();
  } finally { stop(); }
});

test('pending sign-out remains bound to its old owner and can finish only when that owner returns', async () => {
  const original = { ...savedOwner('owner-a', []), signOut: { userId: 'owner-a', everywhere: true } };
  mockGet.mockResolvedValueOnce(JSON.stringify(original));
  mockTokenInfo.mockResolvedValue({ userId: 'owner-b', kind: 'account' });
  const sync = loadSync();
  await expect(sync.requestSignOut(false)).resolves.toBe(false);
  expect(sync.getSyncStatus()).toMatchObject({ signOutPending: true, error: 'sync-owner' });
  expect(mockLogout).not.toHaveBeenCalled();
  expect(lastRecord()).toMatchObject({ ...original, ownerConflict: true });
  mockTokenInfo.mockResolvedValue({ userId: 'owner-a', kind: 'account' });
  await expect(sync.requestSignOut(false)).resolves.toBe(true);
  expect(mockLogout).toHaveBeenCalledWith(true);
  expect(mockClearLocalAccountData).toHaveBeenCalledWith('owner-a');
});

test('unverified local edits while B is active are durably quarantined, even after restart and A returns', async () => {
  // A had already studied. Record its real pending UUID, exact populated shadow and fingerprint.
  const aLearning = { ...emptyLearning(), xpByDay: { '2026-12-28': 10 } };
  const existing = savedOwner('owner-a');
  existing.progressShadow.xpByDay = { '2026-12-28': 10 };
  mockGet.mockResolvedValueOnce(JSON.stringify(existing));
  mockLearning.mockResolvedValue(aLearning);
  mockTokenInfo.mockResolvedValue({ userId: 'owner-a', kind: 'account' });
  mockRequest.mockRejectedValueOnce(Object.assign(new Error('offline'), { kind: 'offline' }));
  let sync = loadSync();
  await expect(sync.flush()).resolves.toBe(false);
  const baseline = lastRecord();
  expect(baseline.ownerStateFingerprint).toMatch(/^[a-f0-9]{64}$/);
  expect(baseline.outbox).toEqual([originalEvent]);
  mockRequest.mockClear();
  mockTokenInfo.mockResolvedValue({ userId: 'owner-b', kind: 'account' });
  await expect(sync.flush()).resolves.toBe(false);
  let conflict = lastRecord();
  expect(conflict).toMatchObject({ owner: 'owner-a', ownerConflict: true, outbox: [originalEvent], shadow: baseline.shadow, progressShadow: baseline.progressShadow, ownerStateFingerprint: baseline.ownerStateFingerprint });
  // Edits behind a different session cannot update A's shadow or UUIDs.
  mockLearning.mockResolvedValue({ ...aLearning, xpByDay: { '2026-12-28': 25 } });
  await expect(sync.flush()).resolves.toBe(false);
  mockTokenInfo.mockResolvedValue({ userId: 'owner-a', kind: 'account' });
  await expect(sync.flush({ pull: true })).resolves.toBe(false);
  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockApplySyncedLearningState).not.toHaveBeenCalled();
  conflict = lastRecord();
  mockGet.mockResolvedValueOnce(JSON.stringify(conflict));
  sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(false);
  expect(mockRequest).not.toHaveBeenCalled();
  expect(sync.getSyncStatus()).toMatchObject({ error: 'sync-owner', pending: 1 });
  // Only the original snapshot (same owner's exact provenance) can replay A's original UUID.
  mockLearning.mockResolvedValue(aLearning);
  mockRequest.mockImplementationOnce(async (_url, options: SyncRequest) => {
    expect(options.body.events).toEqual([originalEvent]);
    await options.getToken();
    return responseFor('owner-a');
  });
  await expect(sync.flush({ pull: true })).resolves.toBe(true);
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(lastRecord().outbox).toEqual([]);
  expect(lastRecord().ownerConflict).toBeUndefined();
});

test('a fresh local study cannot later bind after an existing other session encounters it', async () => {
  mockTokenInfo.mockResolvedValue(null);
  const sync = loadSync();
  await sync.flush();
  mockLearning.mockResolvedValue({ ...emptyLearning(), xpByDay: { '2026-12-28': 10 } });
  mockTokenInfo.mockResolvedValue({ userId: 'existing', kind: 'account' });
  await expect(sync.flush({ pull: true })).resolves.toBe(false);
  expect(lastRecord()).toMatchObject({ owner: null, ownerConflict: true });
  expect(lastRecord().freshUnowned).toBeUndefined();
  mockTokenInfo.mockResolvedValue(null);
  await expect(sync.syncNow()).resolves.toBe(false);
  expect(mockGetToken).not.toHaveBeenCalled();
  expect(mockRequest).not.toHaveBeenCalled();
});

test('keep-local logout for B does not cancel A pending sign-out or discard A queue', async () => {
  const original = { ...savedOwner('owner-a'), signOut: { userId: 'owner-a', everywhere: true } };
  mockGet.mockResolvedValueOnce(JSON.stringify(original));
  mockTokenInfo.mockResolvedValue({ userId: 'owner-b', kind: 'account' });
  mockLogout.mockImplementationOnce(async () => {
    mockTokenInfo.mockResolvedValue(null);
  });
  const sync = loadSync();
  await sync.signOutKeepLocal();
  expect(mockLogout).toHaveBeenCalledTimes(1);
  expect(mockResetLearningState).not.toHaveBeenCalled();
  expect(mockClearLocalAccountData).not.toHaveBeenCalled();
  expect(mockRequest).not.toHaveBeenCalled();
  expect(lastRecord()).toMatchObject({ ...original, ownerConflict: true });
  expect(sync.getSyncStatus()).toMatchObject({ pending: 1, signOutPending: true });
});


const keys4 = ['voice', 'camera', 'live', 'liveVideo'];
const exact = [['voice','4'],['camera','2'],['live','1'],['liveVideo','1']];
const allFlags = () => [mockConsentDevice.voiceConsent,mockConsentDevice.cameraConsent,mockConsentDevice.liveConsent,mockConsentDevice.liveVideoConsent];
const grants = (pairs: string[][], at='2026-12-27T00:00:00.000Z') => pairs.map(([key,version])=>({ key, version, grantedAt: at }));
const saveConsent = (consents: string[], events: unknown[] = [], failedEvents: unknown[] = []) => {
  const rec = savedOwner('test', events);
  // Existing explicit-choice fixture events have their original matching durable provenance.
  // Old-version/unproven grants are intentionally kept opaque.
  const { readConsentIntent } = require('../src/sync/consentProvenance') as typeof import('../src/sync/consentProvenance');
  mockConsentIntents = [...events,...failedEvents].flatMap(event => {
    const intent = readConsentIntent({ ownerId:'test',event });
    return intent ? [intent] : [];
  });
  mockGet.mockResolvedValueOnce(JSON.stringify({...rec, shadow:{...rec.shadow,consents}, failedEvents}));
};
const consentResponse = (consents: ReturnType<typeof grants>, accepted: string[] = []) => {
  const res = responseFor('test', accepted);
  return {...res,snapshot:{...res.snapshot,consents}};
};
const revoke = { type:'consent.revoke' as const,key:'voice',clientEventId:'11111111-1111-4111-8111-111111111111',at:'2026-12-28T00:01:00.000Z'};
const grant = { type:'consent.grant' as const,key:'voice',version:'4',clientEventId:'22222222-2222-4222-8222-222222222222',at:'2026-12-28T00:02:00.000Z'};

test('consent stale and unknown versions cannot activate flags', async () => {
  saveConsent([]);
  mockRequest.mockResolvedValueOnce(consentResponse(grants([['voice','3'],['camera','1'],['live','0'],['liveVideo','2'],['aiProviders.v3','3']])));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(allFlags()).toEqual([false,false,false,false]);
  expect(lastRecord().shadow.consents).toEqual([]);
});
test('consent authoritative empty clears flags on nonreplace', async () => {
  mockConsentDevice={...mockConsentDevice,voiceConsent:true,cameraConsent:true,liveConsent:true,liveVideoConsent:true};
  saveConsent(keys4);
  mockRequest.mockResolvedValueOnce(consentResponse([]));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(allFlags()).toEqual([false,false,false,false]);
  expect(lastRecord().shadow.consents).toEqual([]);
});
test('consent exact current server versions activate their own flags', async () => {
  saveConsent([]);
  mockRequest.mockResolvedValueOnce(consentResponse(grants(exact)));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(allFlags()).toEqual([true,true,true,true]);
  expect(lastRecord().shadow.consents).toEqual(keys4);
});
test('consent unacknowledged revoke cannot be overwritten by stale snapshot', async () => {
  saveConsent([], [revoke]);
  mockRequest.mockResolvedValue(consentResponse(grants([['voice','4']])));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(false);
  await expect(sync.flush({pull:true})).resolves.toBe(false);
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(allFlags()).toEqual([false,false,false,false]);
  expect(lastRecord().failedEvents).toEqual([revoke]);
  expect(mockRequest.mock.calls.map(c=>c[1].body.events)).toEqual([[revoke],[revoke],[revoke]]);
});
test('consent actual current user grant acknowledged preserves ID and flag', async () => {
  mockConsentDevice={...mockConsentDevice,voiceConsent:true};
  saveConsent(['voice'],[grant]);
  mockRequest.mockResolvedValueOnce(consentResponse(grants([['voice','4']],grant.at),[grant.clientEventId]));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(allFlags()).toEqual([true,false,false,false]);
  expect(mockRequest.mock.calls[0][1].body.events).toEqual([grant]);
  expect(lastRecord().outbox).toEqual([]);
});
test('consent explicit revoke during pull is not resurrected', async () => {
  mockConsentDevice={...mockConsentDevice,voiceConsent:true};
  saveConsent(['voice']);
  mockRequest.mockImplementationOnce(async ()=>{
    mockConsentDevice={...mockConsentDevice,voiceConsent:false};
    mockConsentIntents.push({ownerId:'test',event:revoke});
    return consentResponse(grants([['voice','4']]));
  });
  mockRequest.mockImplementation(async (_url,options)=>consentResponse([],(options.body.events as { clientEventId: string }[]).map(e=>e.clientEventId)));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(allFlags()).toEqual([false,false,false,false]);
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  const events=mockRequest.mock.calls.flatMap(c=>c[1].body.events);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({type:'consent.revoke',key:'voice'});
});
test('consent explicit current grant during empty pull remains queued from real choice', async () => {
  saveConsent([]);
  mockRequest.mockImplementationOnce(async ()=>{
    mockConsentDevice={...mockConsentDevice,voiceConsent:true};
    mockConsentIntents.push({ownerId:'test',event:grant});
    return consentResponse([]);
  });
  mockRequest.mockImplementation(async (_url,options)=>consentResponse(grants([['voice','4']]),(options.body.events as { clientEventId: string }[]).map(e=>e.clientEventId)));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(allFlags()).toEqual([true,false,false,false]);
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  const events=mockRequest.mock.calls.flatMap(c=>c[1].body.events);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({type:'consent.grant',key:'voice',version:'4'});
});
test('consent newer acknowledged current grant supersedes old failed revoke across restart without dropping its UUID', async () => {
  mockConsentDevice={...mockConsentDevice,voiceConsent:true};
  saveConsent(['voice'],[grant],[revoke]);
  mockRequest.mockResolvedValueOnce(consentResponse(grants([['voice','4']],grant.at),[grant.clientEventId]));
  let sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  const persisted=lastRecord();
  expect(allFlags()).toEqual([true,false,false,false]);
  expect(persisted.failedEvents).toEqual([revoke]);
  expect(persisted.consentAcks.voice).toEqual(grant);
  expect(persisted.outbox).toEqual([]);
  mockGet.mockResolvedValueOnce(JSON.stringify(persisted));
  mockRequest.mockResolvedValueOnce(consentResponse(grants([['voice','4']],grant.at)));
  sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(allFlags()).toEqual([true,false,false,false]);
  expect(lastRecord().failedEvents).toEqual([revoke]);
  expect(mockRequest.mock.calls.map(c=>c[1].body.events)).toEqual([[grant],[]]);
});

test('consent old-version acknowledgment cannot supersede an actual revoke', async () => {
  const oldGrant={...grant,version:'3'};
  mockConsentDevice={...mockConsentDevice,voiceConsent:true};
  saveConsent(['voice'],[oldGrant],[revoke]);
  mockRequest.mockResolvedValueOnce(consentResponse(grants([['voice','4']])));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(allFlags()).toEqual([false,false,false,false]);
  expect(lastRecord().failedEvents).toEqual([revoke,oldGrant]);
  expect(lastRecord().consentAcks?.voice).toBeUndefined();
  expect(mockRequest.mock.calls.map(c=>c[1].body.events)).toEqual([[]]);
});

test('consent acknowledged revoke cannot be resurrected by a stale current-version snapshot or equal-time grant', async () => {
  const ambiguousGrant={...grant,at:revoke.at};
  saveConsent([], [revoke,ambiguousGrant]);
  mockRequest.mockResolvedValueOnce(consentResponse(grants([['voice','4']]),[revoke.clientEventId]));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(allFlags()).toEqual([false,false,false,false]);
  expect(lastRecord().consentAcks.voice).toEqual(revoke);
  // Same-time revoke wins before transport; keep the older/ambiguous proof opaque, never send it.
  expect(mockRequest.mock.calls[0][1].body.events).toEqual([revoke]);
  expect(lastRecord().failedEvents).toContainEqual(ambiguousGrant);
});

test('consent failed current grant is retained but cannot auto-enable a false flag without acknowledgment', async () => {
  mockConsentDevice={...mockConsentDevice,voiceConsent:true};
  saveConsent(['voice'],[grant]);
  mockRequest.mockResolvedValue(consentResponse([]));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(false);
  await expect(sync.flush({pull:true})).resolves.toBe(false);
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(allFlags()).toEqual([false,false,false,false]);
  expect(lastRecord().failedEvents).toEqual([grant]);
  mockRequest.mockResolvedValueOnce(consentResponse(grants([['voice','4']])));
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(allFlags()).toEqual([false,false,false,false]);
  expect(lastRecord().failedEvents).toEqual([grant]);
});

test('consent acknowledged intent is owner-bound and is discarded only on explicit owner replacement', async () => {
  mockGet.mockResolvedValueOnce(JSON.stringify({...savedOwner('owner-a',[]),consentAcks:{voice:revoke}}));
  mockTokenInfo.mockResolvedValue({userId:'owner-a',kind:'guest'});
  const res=responseFor('owner-b',[]);
  mockRequest.mockResolvedValueOnce({...res,snapshot:{...res.snapshot,consents:grants([['voice','4']])}});
  const sync=loadSync();
  await sync.pullAndReplace(async ()=>{mockTokenInfo.mockResolvedValue({userId:'owner-b',kind:'account'});});
  expect(allFlags()).toEqual([true,false,false,false]);
  expect(lastRecord().owner).toBe('owner-b');
  expect(lastRecord().consentAcks).toBeUndefined();
});

test('consent old boolean after remote-store/sync-store interruption never generates grants', async () => {
  mockConsentDevice={...mockConsentDevice,voiceConsent:true,cameraConsent:true,liveConsent:true,liveVideoConsent:true};
  saveConsent([]);
  mockRequest.mockResolvedValueOnce(consentResponse([]));
  const sync=loadSync();await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(mockRequest.mock.calls.map(c=>c[1].body.events)).toEqual([[]]);
  expect(allFlags()).toEqual([false,false,false,false]);
});
test('consent unproven old current-version grant is opaque; authentic current server row restores without replay', async () => {
  const rec=savedOwner('test',[grant]);
  mockGet.mockResolvedValueOnce(JSON.stringify(rec));
  mockRequest.mockResolvedValueOnce(consentResponse(grants([['voice','4']],grant.at)));
  const sync=loadSync();await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(mockRequest.mock.calls.map(c=>c[1].body.events)).toEqual([[]]);
  expect(lastRecord().failedEvents).toEqual([grant]);expect(allFlags()).toEqual([true,false,false,false]);
});
test('consent original explicit action retries same UUID/time and retires only after successful ACK and persisted shadow', async () => {
  saveConsent([]);
  mockConsentIntents=[{ownerId:'test',event:grant},{ownerId:'foreign',event:{...grant,clientEventId:'33333333-3333-4333-8333-333333333333'}}];
  mockConsentDevice={...mockConsentDevice,voiceConsent:true};
  mockRequest.mockRejectedValueOnce(new Error('offline'));
  const sync=loadSync();await expect(sync.flush({pull:true})).resolves.toBe(false);
  expect(lastRecord().outbox).toEqual([grant]);expect(mockRetireConsent).not.toHaveBeenCalled();
  mockRequest.mockResolvedValueOnce(consentResponse(grants([['voice','4']],grant.at),[grant.clientEventId]));
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(mockRequest.mock.calls.map(c=>c[1].body.events)).toEqual([[grant],[grant]]);
  expect(lastRecord().outbox).toEqual([]);
  expect(mockConsentIntents).toEqual([{ownerId:'foreign',event:{...grant,clientEventId:'33333333-3333-4333-8333-333333333333'}}]);
});
test('consent recorded same-owner revoke remains exact and newer authenticated server grant may restore without new write', async () => {
  const rec=savedOwner('test',[revoke]);
  mockGet.mockResolvedValueOnce(JSON.stringify(rec));
  mockRequest.mockResolvedValueOnce(consentResponse(grants([['voice','4']],grant.at),[revoke.clientEventId]));
  const sync=loadSync();await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(mockRequest.mock.calls.map(c=>c[1].body.events)).toEqual([[revoke]]);
  expect(allFlags()).toEqual([true,false,false,false]);expect(lastRecord().consentAcks.voice).toEqual(revoke);
});
test('consent explicit authority captures original time, owner and invalidates after account changes', async () => {
  saveConsent([]);
  const sync=loadSync();
  const at='2026-12-29T06:58:00.000Z';
  expect(mockConsentAuthority).toBeTruthy();
  const action=await mockConsentAuthority!([{key:'camera',allowed:true}],at);
  expect(action?.intents[0]).toMatchObject({ownerId:'test',event:{type:'consent.grant',key:'camera',version:'2',at}});
  expect(action?.intents[0].event.clientEventId).toMatch(/^[0-9a-f-]{36}$/i);
  expect(await action!.isCurrent()).toBe(true);
  mockTokenInfo.mockResolvedValue({userId:'other',kind:'account'});
  expect(await action!.isCurrent()).toBe(false);
  expect(mockRequest).not.toHaveBeenCalled();
  expect(sync).toBeTruthy();
});

type LearningFixture = ReturnType<typeof emptyLearning>;
const captureLearning = (initial: LearningFixture) => {
  let applied: LearningFixture | undefined;
  mockLearning.mockResolvedValue(initial);
  mockApplySyncedLearningState.mockImplementationOnce(async updater => {
    applied = updater(await mockLearning()) as LearningFixture;
    mockLearning.mockResolvedValue(applied);
    return applied;
  });
  return () => applied;
};
/** Accurate local disk adapter for destructive replacement cases: archive
 * readback/reset are intentional product gates, not acknowledged no-op mocks. */
function enableArchiveFixture(){
  const disk=new Map<string,string>();
  mockGet.mockImplementation(async(k:string)=>disk.get(k)??null);
  mockSet.mockImplementation(async(k:string,v:string)=>{disk.set(k,v);});
  mockResetLearningState.mockImplementation(async()=>{
    const next=emptyLearning();mockLearning.mockResolvedValue(next);disk.set('cutit_rn_learning_v1',JSON.stringify(next));
  });
  mockConsentApply.mockImplementation(async(patch)=>{
    mockConsentDevice={...mockConsentDevice,...patch};
    disk.set('cutit_rn_device_settings',JSON.stringify(mockConsentDevice));
  });
  return disk;
}
const progressResponse = (dailyGoal: 5|10|15|20|null, frozen: string[] = [], goalMet: string[] = [], accepted: string[] = []) => {
  const res = consentResponse([], accepted);
  return {...res,snapshot:{...res.snapshot,dayFlags:{frozen,goalMet},progressState:dailyGoal===null?null:{lessonsDone:0,freezes:1,dailyGoal}}};
};
test.each([5,15,20] as const)('progress uses actual device daily goal %s, not ten', async (dailyGoal) => {
  mockConsentDevice={...mockConsentDevice,dailyGoal};
  mockLearning.mockResolvedValue({...emptyLearning(),lessonsDone:1});
  saveConsent([]);
  mockRequest.mockImplementationOnce(async (_url,options: SyncRequest)=>progressResponse(null,[],[],(options.body.events as {clientEventId:string}[]).map(e=>e.clientEventId)));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(mockRequest.mock.calls[0][1].body.events).toEqual([expect.objectContaining({type:'progress.set',dailyGoal,lessonsDone:1})]);
  expect(mockConsentDevice.dailyGoal).toBe(dailyGoal);
  expect(lastRecord().progressShadow.scalars).toBe(JSON.stringify([1,0,dailyGoal]));
});
test('progress imported synced daily goal and flags do not emit any duplicate events', async () => {
  mockConsentDevice={...mockConsentDevice,dailyGoal:5};
  const saved=savedOwner('test',[]);
  mockGet.mockResolvedValueOnce(JSON.stringify({
    ...saved,progressShadow:{...saved.progressShadow,scalars:'[0,0,5]',frozenDays:['2026-12-24'],goalDays:['2026-12-23']},
  }));
  const observed=captureLearning({...emptyLearning(),frozenDays:['2026-12-24']});
  mockRequest.mockResolvedValueOnce(progressResponse(null));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(mockRequest.mock.calls[0][1].body.events).toEqual([]);
  expect(mockConsentDevice.dailyGoal).toBe(5);
  expect(observed()?.frozenDays).toEqual(['2026-12-24']);
  expect(lastRecord().progressShadow).toMatchObject({scalars:'[0,0,5]',frozenDays:['2026-12-24'],goalDays:['2026-12-23']});
});
test('progress same owner pulls actual server goal and unions frozen days and synced day shadow', async () => {
  const saved=savedOwner('test',[]);
  mockGet.mockResolvedValueOnce(JSON.stringify({
    ...saved,progressShadow:{...saved.progressShadow,frozenDays:['2026-12-24'],goalDays:['2026-12-23']},
  }));
  const observed=captureLearning({...emptyLearning(),frozenDays:['2026-12-24','2026-12-25']});
  mockRequest.mockResolvedValueOnce(progressResponse(15,['2026-12-24','2026-12-26'],['2026-12-26']));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(mockConsentDevice.dailyGoal).toBe(15);
  expect(observed()?.frozenDays).toEqual(['2026-12-24','2026-12-25','2026-12-26']);
  expect(lastRecord().progressShadow).toMatchObject({scalars:'[0,1,15]',frozenDays:['2026-12-24','2026-12-26'],goalDays:['2026-12-23','2026-12-26']});
  expect(mockRequest.mock.calls[0][1].body.events).toEqual([]);
});
test('progress explicit owner replacement takes only destination frozen days and actual daily goal', async () => {
  enableArchiveFixture();
  mockConsentDevice={...mockConsentDevice,dailyGoal:20};
  const saved=savedOwner('owner-a',[]);
  mockGet.mockResolvedValueOnce(JSON.stringify({
    ...saved,progressShadow:{...saved.progressShadow,scalars:'[0,0,20]',frozenDays:['2026-12-24'],goalDays:['2026-12-23']},
  }));
  mockTokenInfo.mockResolvedValue({userId:'owner-a',kind:'guest'});
  const observed=captureLearning({...emptyLearning(),frozenDays:['2026-12-24','2026-12-25']});
  const res=progressResponse(5,['2026-12-26'],['2026-12-26']);
  mockRequest.mockResolvedValueOnce({...res,snapshot:{...res.snapshot,userId:'owner-b'}});
  const sync=loadSync();
  await sync.pullAndReplace(async()=>{mockTokenInfo.mockResolvedValue({userId:'owner-b',kind:'account'});});
  expect(mockConsentDevice.dailyGoal).toBe(5);
  expect(observed()?.frozenDays).toEqual(['2026-12-26']);
  expect(lastRecord().progressShadow).toMatchObject({scalars:'[0,1,5]',frozenDays:['2026-12-26'],goalDays:['2026-12-26']});
  expect(mockRequest.mock.calls[0][1].body.events).toEqual([]);
});
test('progress actual local goal change during pull is retained and sent once, no fake XP or flags', async () => {
  saveConsent([]);
  mockRequest.mockImplementationOnce(async ()=>{
    mockConsentDevice={...mockConsentDevice,dailyGoal:20};
    return progressResponse(15);
  });
  mockRequest.mockImplementation(async (_url,options:SyncRequest)=>progressResponse(20,[],[],(options.body.events as {clientEventId:string}[]).map(e=>e.clientEventId)));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(mockConsentDevice.dailyGoal).toBe(20);
  expect(mockRequest.mock.calls.flatMap(c=>c[1].body.events)).toEqual([expect.objectContaining({type:'progress.set',dailyGoal:20})]);
  expect(lastRecord().outbox).toEqual([]);
  // The supplied server snapshot itself has one held freeze. Preserve that
  // actual server balance while retaining the local goal, not a mock's old zero.
  expect((await mockLearning()).freezes).toBe(1);
  expect(lastRecord().progressShadow.scalars).toBe('[0,1,20]');
});
test('progress imported pending day.mark keeps its UUID and no inferred freeze event is created', async () => {
  const pending={type:'day.mark',clientEventId:'44444444-4444-4444-8444-444444444444',at:'2026-12-28T00:00:00.000Z',day:'2026-12-25',freezeUsed:true};
  const saved=savedOwner('test',[pending]);
  mockGet.mockResolvedValueOnce(JSON.stringify({
    ...saved,progressShadow:{...saved.progressShadow,frozenDays:['2026-12-24'],goalDays:[]},
  }));
  captureLearning({...emptyLearning(),frozenDays:['2026-12-24','2026-12-25']});
  mockRequest.mockResolvedValueOnce(progressResponse(null,['2026-12-25'],[],[pending.clientEventId]));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(mockRequest.mock.calls.map(c=>c[1].body.events)).toEqual([[pending]]);
  expect(lastRecord().outbox).toEqual([]);
  expect(lastRecord().progressShadow.frozenDays).toEqual(['2026-12-24','2026-12-25']);
});

test('progress unacknowledged chosen goal keeps original failed UUID and does not create duplicates', async () => {
  mockConsentDevice={...mockConsentDevice,dailyGoal:15};
  const pending={type:'progress.set',clientEventId:'55555555-5555-4555-8555-555555555555',at:'2026-12-28T00:00:00.000Z',lessonsDone:0,freezes:0,dailyGoal:15};
  const saved=savedOwner('test',[pending]);
  mockGet.mockResolvedValueOnce(JSON.stringify({...saved,progressShadow:{...saved.progressShadow,scalars:'[0,0,15]'}}));
  mockRequest.mockResolvedValue(progressResponse(10));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(false);
  await expect(sync.flush({pull:true})).resolves.toBe(false);
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(mockConsentDevice.dailyGoal).toBe(15);
  expect(lastRecord().failedEvents).toEqual([pending]);
  expect(mockRequest.mock.calls.map(c=>c[1].body.events)).toEqual([[pending],[pending],[pending]]);
  expect(lastRecord().outbox).toEqual([]);
});

test.each([
  { lessonsByDay: { '2026-12-25': 2 } },
  { lessonsByDaySince: '2026-12-26' },
  { lessonQuestDay: '2026-12-26' },
])('provenance counts or coverage marker alone prevents claiming a fresh owner: %p', async (legacy) => {
  mockLearning.mockResolvedValue({...emptyLearning(),...legacy});
  mockTokenInfo.mockResolvedValue({userId:'unrelated-account',kind:'account'});
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(false);
  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockApplySyncedLearningState).not.toHaveBeenCalled();
  expect(sync.getSyncStatus().error).toBe('sync-owner');
  expect(await mockLearning()).toMatchObject(legacy);
});
test('provenance wrong owner cannot adopt real previous owner counts, source state stays intact', async () => {
  const old={...emptyLearning(),lessonsByDay:{'2026-12-25':3},lessonQuestDay:'2026-12-25'};
  mockLearning.mockResolvedValue(old);
  mockGet.mockResolvedValueOnce(JSON.stringify(savedOwner('owner-a',[])));
  mockTokenInfo.mockResolvedValue({userId:'owner-b',kind:'account'});
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(false);
  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockApplySyncedLearningState).not.toHaveBeenCalled();
  expect(lastRecord()).toMatchObject({owner:'owner-a',ownerConflict:true});
  expect(await mockLearning()).toEqual(old);
});
test('provenance same-owner snapshot retains exact known counts, partial coverage and quest flags without new events', async () => {
  const local={...emptyLearning(),lessonsDone:5,lessonsByDay:{'2026-12-24':2,'2026-12-26':3},
    lessonsByDaySince:'2026-12-24',lessonQuestDay:'2026-12-26',reviewedQuestDay:'2026-12-25',advancedQuestDay:'2026-12-26'};
  const saved=savedOwner('test',[]);
  mockGet.mockResolvedValueOnce(JSON.stringify({...saved,progressShadow:{...saved.progressShadow,scalars:'[5,0,10]'}}));
  const observed=captureLearning(local);
  mockRequest.mockResolvedValueOnce(progressResponse(10));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(observed()).toMatchObject({
    lessonsByDay:local.lessonsByDay,lessonsByDaySince:local.lessonsByDaySince,lessonQuestDay:local.lessonQuestDay,
    reviewedQuestDay:local.reviewedQuestDay,advancedQuestDay:local.advancedQuestDay,lessonsDone:5,
  });
  expect(mockRequest.mock.calls[0][1].body.events).toEqual([]);
});
test.each([true,false])('provenance explicit different owner clears prior local counts and quest dates; incoming history=%s', async (hasHistory) => {
  enableArchiveFixture();
  const local={...emptyLearning(),lessonsDone:5,lessonsByDay:{'2026-12-24':2,'2026-12-26':3},
    lessonsByDaySince:'2026-12-24',lessonQuestDay:'2026-12-26',reviewedQuestDay:'2026-12-25',advancedQuestDay:'2026-12-26'};
  mockGet.mockResolvedValueOnce(JSON.stringify(savedOwner('owner-a',[])));
  const observed=captureLearning(local);
  mockTokenInfo.mockResolvedValue({userId:'owner-a',kind:'guest'});
  const res=progressResponse(10);
  const destination={...res.snapshot,userId:'owner-b',progressState:hasHistory?{lessonsDone:3,freezes:0,dailyGoal:10}:null,
    lessons:hasHistory?[{lessonId:'other-lesson',status:'completed',bestScore:100,completedAt:'2026-12-26T00:00:00.000Z'}]:[]};
  mockRequest.mockResolvedValueOnce({...res,snapshot:destination});
  const sync=loadSync();
  await sync.pullAndReplace(async()=>{mockTokenInfo.mockResolvedValue({userId:'owner-b',kind:'account'});});
  expect(observed()?.lessonsByDay).toEqual(hasHistory?undefined:{});
  expect(observed()?.lessonsByDaySince).toBeUndefined();
  expect(observed()?.lessonQuestDay).toBeUndefined();
  expect(observed()?.reviewedQuestDay).toBeUndefined();
  expect(observed()?.advancedQuestDay).toBeUndefined();
  expect(observed()?.lessonsDone).toBe(hasHistory?3:0);
  expect(observed()?.xpByDay).toEqual({});
  expect(lastRecord().owner).toBe('owner-b');
  expect(mockRequest.mock.calls[0][1].body.events).toEqual([]);
});
test('provenance failed explicit owner switch never erases the known source ledger', async () => {
  enableArchiveFixture();
  const local={...emptyLearning(),lessonsDone:3,lessonsByDay:{'2026-12-25':3},lessonQuestDay:'2026-12-25'};
  mockGet.mockResolvedValueOnce(JSON.stringify(savedOwner('owner-a',[])));
  mockLearning.mockResolvedValue(local);
  mockTokenInfo.mockResolvedValue({userId:'owner-a',kind:'guest'});
  const sync=loadSync();
  await expect(sync.pullAndReplace(async()=>{throw new Error('switch failed');})).rejects.toThrow('switch failed');
  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockApplySyncedLearningState).not.toHaveBeenCalled();
  expect(await mockLearning()).toEqual(local);
});

test('provenance previous owner conflict cannot be reopened using a count coverage marker without owner fingerprint', async () => {
  mockLearning.mockResolvedValue({...emptyLearning(),lessonsByDaySince:'2026-12-25'});
  mockTokenInfo.mockResolvedValue({userId:'owner-a',kind:'account'});
  mockGet.mockResolvedValueOnce(JSON.stringify({...savedOwner('owner-a',[]),ownerConflict:true}));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(false);
  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockApplySyncedLearningState).not.toHaveBeenCalled();
  expect(mockSet).not.toHaveBeenCalled();
  expect(sync.getSyncStatus().error).toBe('sync-owner');
  expect(await mockLearning()).toMatchObject({lessonsByDaySince:'2026-12-25'});
});
test('provenance destination with real study activity but no per-day ledger is unknown, not fabricated zero', async () => {
  enableArchiveFixture();
  const local={...emptyLearning(),lessonsByDay:{'2026-12-24':2}};
  mockGet.mockResolvedValueOnce(JSON.stringify(savedOwner('owner-a',[])));
  const observed=captureLearning(local);
  mockTokenInfo.mockResolvedValue({userId:'owner-a',kind:'guest'});
  const res=progressResponse(null);
  mockRequest.mockResolvedValueOnce({...res,snapshot:{...res.snapshot,userId:'owner-b',xp:{byDay:{'2026-12-26':7}}}});
  const sync=loadSync();
  await sync.pullAndReplace(async()=>{mockTokenInfo.mockResolvedValue({userId:'owner-b',kind:'account'});});
  expect(observed()?.lessonsByDay).toBeUndefined();
  expect(observed()?.xpByDay).toEqual({'2026-12-26':7});
  expect(mockRequest.mock.calls[0][1].body.events).toEqual([]);
});


const freezeDay = '2026-12-25';
const freezeOwner = 'test';
const freezeMarker: PendingFreezeSpend = { ownerId: freezeOwner, day:freezeDay, clientEventId:'88888888-8888-4888-8888-888888888888',at:'2026-12-26T12:00:00.000Z' };
const spentEvent = { type:'day.mark',day:freezeDay,freezeUsed:true,clientEventId:freezeMarker.clientEventId,at:freezeMarker.at };
const beforeFreeze = { ...emptyLearning(), xpByDay:{'2026-12-24':75}, lessonsDone:5, freezes:1 };
const afterFreeze = { ...beforeFreeze, freezes:0, frozenDays:[freezeDay], pendingFreezeSpends:[freezeMarker] };
const freezeRec = (balance=1, owner=freezeOwner) => {
  const rec=savedOwner(owner,[]);
  return {...rec,progressShadow:{...rec.progressShadow,xpByDay:beforeFreeze.xpByDay,scalars:JSON.stringify([5,balance,10]),frozenDays:[],goalDays:[]}};
};
const freezeResponse = (balance:number, dates:string[], accepted:string[]=[], duplicates:string[]=[]) => {
  const res=progressResponse(10,dates,[],accepted);
  return {...res,duplicates,snapshot:{...res.snapshot,xp:{byDay:beforeFreeze.xpByDay},progressState:{lessonsDone:5,freezes:balance,dailyGoal:10}}};
};
test('Home owner-confirmed genuine marker is queued before network; offline restart retries same day.mark UUID, no XP/duplicates', async () => {
  mockGet.mockResolvedValueOnce(JSON.stringify(freezeRec()));
  mockLearning.mockResolvedValue(beforeFreeze);
  mockSettleOwnedFreezes.mockImplementationOnce(async (owner,guard,_id,now) => {
    expect(owner).toBe(freezeOwner); expect(guard()).toBe(true); expect(now.toISOString()).toBe(freezeMarker.at);
    mockLearning.mockResolvedValue(afterFreeze); return 1;
  });
  const sync=loadSync();
  await expect(sync.settleHomeFreezes(new Date(freezeMarker.at))).resolves.toBe(1);
  expect(mockRequest).not.toHaveBeenCalled();
  const saved=lastRecord();
  expect(saved.outbox).toEqual([spentEvent,expect.objectContaining({type:'progress.set',lessonsDone:5,freezes:0,dailyGoal:10})]);
  mockRequest.mockRejectedValueOnce(Object.assign(Error('offline'),{kind:'offline'}));
  await expect(sync.flush({pull:true})).resolves.toBe(false);
  expect(lastRecord().outbox).toEqual(saved.outbox);
  const disk=lastRecord();
  mockGet.mockResolvedValueOnce(JSON.stringify(disk));
  const restored=loadSync();
  mockRequest.mockImplementationOnce(async (_url,options:SyncRequest)=>freezeResponse(0,[freezeDay],[],(options.body.events as {clientEventId:string}[]).map(e=>e.clientEventId)));
  await expect(restored.flush({pull:true})).resolves.toBe(true);
  expect(mockRequest.mock.calls[1][1].body.events).toEqual(saved.outbox);
  expect(await mockLearning()).toMatchObject({freezes:0,frozenDays:[freezeDay],xpByDay:beforeFreeze.xpByDay});
  expect((await mockLearning()).pendingFreezeSpends).toBeUndefined();
  expect(lastRecord().outbox).toEqual([]);
  mockRequest.mockResolvedValueOnce(freezeResponse(0,[freezeDay]));
  await expect(restored.flush({pull:true})).resolves.toBe(true);
  expect(mockRequest.mock.calls[2][1].body.events).toEqual([]);
});
test('real server decrease reconciles same-owner held balance; imported raw calendar never creates day.mark', async () => {
  mockGet.mockResolvedValueOnce(JSON.stringify(freezeRec(1)));
  mockLearning.mockResolvedValue({...beforeFreeze,frozenDays:['2026-12-20']});
  mockRequest.mockResolvedValueOnce(freezeResponse(0,[freezeDay]));
  const sync=loadSync();
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(mockRequest.mock.calls[0][1].body.events).toEqual([]);
  expect(await mockLearning()).toMatchObject({freezes:0,frozenDays:['2026-12-20',freezeDay]});
  expect(lastRecord().progressShadow.scalars).toBe('[5,0,10]');
});
test('wrong current owner blocks local spend and replay, retaining original old owner provenance', async () => {
  mockGet.mockResolvedValueOnce(JSON.stringify(freezeRec()));
  mockLearning.mockResolvedValue(afterFreeze);
  mockTokenInfo.mockResolvedValue({userId:'other-owner',kind:'account'});
  const sync=loadSync();
  await expect(sync.settleHomeFreezes(new Date(freezeMarker.at))).resolves.toBe(0);
  await expect(sync.flush({pull:true})).resolves.toBe(false);
  expect(mockSettleOwnedFreezes).not.toHaveBeenCalled(); expect(mockRequest).not.toHaveBeenCalled();
  expect((await mockLearning()).pendingFreezeSpends).toEqual([freezeMarker]);
});

test('explicit deleted B scope cannot erase A queue; unknown events never infer owner',async()=>{
 const original=savedOwner('owner-a');
 mockGet.mockResolvedValue(JSON.stringify(original));
 const sync=loadSync();
 const scope={ownerId:'owner-b',clearOwnerOnly:()=>mockClearLocalChatHistory('owner-b')};
 await sync.resetLocalSync(async()=>{},()=>mockClearLocalAccountData('owner-b'),scope);
 expect(mockClearLocalChatHistory).toHaveBeenCalledWith('owner-b');expect(mockClearLocalAccountData).not.toHaveBeenCalled();
 expect(mockResetLearningState).not.toHaveBeenCalled();expect(sync.getSyncStatus().pending).toBe(1);
 const stop=sync.startAccountSync();
 try{
  mockUserChange?.({reason:'remote-deleted',userId:null});
  await new Promise<void>(r=>setTimeout(r,0));
  expect(mockClearLocalChatHistory).toHaveBeenCalledTimes(1);
  expect(mockResetLearningState).not.toHaveBeenCalled();
 }finally{stop();}
});
test('same owner with divergent unproven local fingerprint is retained on confirmed deletion',async()=>{
 const original={...savedOwner('owner-a'),ownerConflict:true,ownerStateFingerprint:'a'.repeat(64)};
 mockGet.mockResolvedValue(JSON.stringify(original));
 const sync=loadSync();
 await expect(sync.resetLocalSync(async()=>{},()=>mockClearLocalAccountData('owner-a'),
  {ownerId:'owner-a',clearOwnerOnly:()=>mockClearLocalChatHistory('owner-a')})).rejects.toThrow('owner-deletion-unowned-retained');
 expect(mockClearLocalChatHistory).toHaveBeenCalledWith('owner-a');expect(mockResetLearningState).not.toHaveBeenCalled();
 expect(sync.getSyncStatus().pending).toBe(1);
});

type P0Attempt = { skill: string; itemRef: string; correct: boolean; at: string; score?: number };
const attemptsFixture = (attempts: P0Attempt[]): LearningFixture =>
  ({ ...emptyLearning(), attempts: attempts as unknown as LearningFixture['attempts'] });
const attemptAt = '2026-12-28T11:00:00.000Z';
const attempt = (itemRef: string, correct: boolean, score: number): P0Attempt =>
  ({ skill: 'drill', itemRef, correct, score, at: attemptAt });
const wireAttempt = ({ itemRef: _itemRef, ...wire }: P0Attempt) => wire;

test('P0 attempt merge preserves distinct marks at the same timestamp and maximum exact multiplicity', async () => {
  const local = [attempt('local-false', false, 25), attempt('local-a', true, 75), attempt('local-b', true, 75)];
  mockLearning.mockResolvedValue(attemptsFixture(local));
  const disk = savedOwner('test', []);
  mockGet.mockResolvedValueOnce(JSON.stringify({ ...disk, shadow: { ...disk.shadow, attemptCursor: attemptAt } }));
  const remote = [wireAttempt(local[0]), wireAttempt(local[1]), wireAttempt(local[1]), wireAttempt(local[1]), wireAttempt(attempt('remote', true, 90))];
  const response = { ...responseFor('test', []), snapshot: { ...responseFor('test', []).snapshot, attempts: remote } };
  mockRequest.mockResolvedValue(response);
  const sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(true);
  expect(mockRequest.mock.calls[0][1].body.events).toEqual([]);
  const merged = (await mockLearning()).attempts as P0Attempt[];
  expect(merged.map(wireAttempt)).toEqual([wireAttempt(local[0]), wireAttempt(local[1]), wireAttempt(local[1]), wireAttempt(local[1]), wireAttempt(attempt('remote', true, 90))]);
  expect(merged.slice(0, 3).map(x => x.itemRef)).toEqual(local.map(x => x.itemRef));
  await expect(sync.flush({ pull: true })).resolves.toBe(true);
  expect(mockRequest.mock.calls.map(c => c[1].body.events)).toEqual([[], []]);
  expect((await mockLearning()).attempts).toEqual(merged);
});

test('P0 a genuine identical same-time attempt after a pull receives exactly one new UUID', async () => {
  const one = attempt('earlier', true, 80), two = attempt('new-local-item', true, 80);
  mockLearning.mockResolvedValue(attemptsFixture([one]));
  const disk = savedOwner('test', []);
  mockGet.mockResolvedValueOnce(JSON.stringify({ ...disk, shadow: { ...disk.shadow, attemptCursor: attemptAt } }));
  const res = responseFor('test', []);
  mockRequest.mockResolvedValueOnce({ ...res, snapshot: { ...res.snapshot, attempts: [wireAttempt(one)] } });
  const sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(true);
  expect(mockRequest.mock.calls[0][1].body.events).toEqual([]);
  mockLearning.mockResolvedValue(attemptsFixture([one, two]));
  mockRequest.mockImplementationOnce(async (_url, opts: SyncRequest) => ({
    ...res, accepted: (opts.body.events as { clientEventId: string }[]).map(e => e.clientEventId),
    snapshot: { ...res.snapshot, attempts: [wireAttempt(one), wireAttempt(two)] },
  }));
  await expect(sync.flush({ pull: true })).resolves.toBe(true);
  expect(mockRequest.mock.calls[1][1].body.events).toEqual([expect.objectContaining({
    type: 'attempt.add', clientEventId: expect.any(String), attempt: wireAttempt(two),
  })]);
  expect((await mockLearning()).attempts).toEqual([one, two]);
  expect(lastRecord().outbox).toEqual([]);
});

test('P0 full outbox never drops old UUIDs; partial real XP delta survives offline restart and drains after ACK', async () => {
  const oldDay = '2026-12-25', newDay = '2026-12-26';
  const old = Array.from({ length: 4999 }, (_, i) => ({
    type: 'xp.add', clientEventId: '11111111-1111-4111-8111-' + String(i).padStart(12, '0'),
    at: '2026-12-25T00:00:00.000Z', source: 'path', amount: 1, day: oldDay,
  }));
  const disk = savedOwner('test', old);
  const local = { ...emptyLearning(), xpByDay: { [oldDay]: 4999, [newDay]: 1500 } };
  mockLearning.mockResolvedValue(local);
  mockGet.mockResolvedValueOnce(JSON.stringify({ ...disk, progressShadow: { ...disk.progressShadow, xpByDay: { [oldDay]: 4999 } } }));
  mockRequest.mockRejectedValueOnce(Object.assign(new Error('offline'), { kind: 'offline' }));
  let sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(false);
  const persisted = lastRecord();
  expect(persisted.outbox).toHaveLength(5000);
  expect(persisted.outbox.slice(0, 4999)).toEqual(old);
  const firstNew = persisted.outbox.at(-1);
  expect(firstNew).toMatchObject({ type: 'xp.add', day: newDay, amount: 1000 });
  expect(persisted.progressShadow.xpByDay[newDay]).toBe(1000);
  expect(mockRequest.mock.calls[0][1].body.events).toEqual(old.slice(0, 200));

  mockGet.mockResolvedValueOnce(JSON.stringify(persisted));
  type XpEvent = { clientEventId: string; type: string; day: string; amount: number };
  const sent: XpEvent[] = [];
  const server: Record<string, number> = {};
  mockRequest.mockImplementation(async (_url, options: SyncRequest) => {
    const events = options.body.events as XpEvent[];
    expect(events.length).toBeLessThanOrEqual(200);
    for (const e of events) {
      expect(e.type).toBe('xp.add');
      sent.push(e);
      server[e.day] = (server[e.day] ?? 0) + e.amount;
    }
    const res = responseFor('test', events.map(e => e.clientEventId));
    return { ...res, snapshot: { ...res.snapshot, xp: { byDay: { ...server } } } };
  });
  sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(true);
  expect(sent.slice(0, 4999)).toEqual(old);
  expect(sent[4999]).toEqual(firstNew);
  expect(sent[5000]).toMatchObject({ type: 'xp.add', day: newDay, amount: 500 });
  expect(sent).toHaveLength(5001);
  expect(new Set(sent.map(e => e.clientEventId)).size).toBe(5001);
  expect(server).toEqual(local.xpByDay);
  expect((await mockLearning()).xpByDay).toEqual(local.xpByDay);
  expect(lastRecord().progressShadow.xpByDay).toEqual(local.xpByDay);
  expect(lastRecord().outbox).toEqual([]);
});

test('P0 a local XP delta and identical attempt during a pull are not swallowed by larger remote progress', async () => {
  const day = '2026-12-28';
  const one = attempt('existing-local', true, 80), two = attempt('late-local', true, 80);
  const local = { ...attemptsFixture([one]), xpByDay: { [day]: 10 } };
  mockLearning.mockResolvedValue(local);
  const disk = savedOwner('test', []);
  mockGet.mockResolvedValueOnce(JSON.stringify({ ...disk, shadow: { ...disk.shadow, attemptCursor: attemptAt },
    progressShadow: { ...disk.progressShadow, xpByDay: local.xpByDay } }));
  const response = responseFor('test', []);
  // The server has an extra matching attempt from another device. This new
  // local occurrence was not part of the empty request and must remain distinct.
  mockRequest.mockImplementationOnce(async () => {
    mockLearning.mockResolvedValue({ ...attemptsFixture([one, two]), xpByDay: { [day]: 15 } });
    return { ...response, snapshot: { ...response.snapshot, xp: { byDay: { [day]: 20 } },
      attempts: [wireAttempt(one), wireAttempt(one)] } };
  }).mockImplementationOnce(async (_url, opts: SyncRequest) => ({
    ...response, accepted: (opts.body.events as { clientEventId: string }[]).map(e => e.clientEventId),
    snapshot: { ...response.snapshot, xp: { byDay: { [day]: 25 } },
      attempts: [wireAttempt(one), wireAttempt(one), wireAttempt(one)] },
  }));
  const sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(true);
  expect(mockRequest.mock.calls[0][1].body.events).toEqual([]);
  expect(mockRequest.mock.calls[1][1].body.events).toEqual([
    expect.objectContaining({ type: 'attempt.add', clientEventId: expect.any(String), attempt: wireAttempt(two) }),
    expect.objectContaining({ type: 'xp.add', clientEventId: expect.any(String), amount: 5, day }),
  ]);
  const merged = await mockLearning();
  expect(merged.xpByDay).toEqual({ [day]: 25 });
  expect((merged.attempts as P0Attempt[]).map(x => x.itemRef)).toEqual(['existing-local', 'late-local', 'drill']);
  expect(lastRecord().outbox).toEqual([]);
  expect(lastRecord().progressShadow.xpByDay).toEqual({ [day]: 25 });
});

test('P0 a bounded full remote attempt history cannot trim a genuine unsent local attempt before it is queued', async () => {
  const late = attempt('local-old-time', true, 95);
  const disk = savedOwner('test', []);
  mockGet.mockResolvedValueOnce(JSON.stringify(disk));
  const remote = Array.from({ length: 1000 }, (_, i) => ({
    ...wireAttempt(late), at: new Date(Date.parse(attemptAt) + (i + 1) * 1000).toISOString(),
  }));
  const response = responseFor('test', []);
  mockRequest.mockImplementationOnce(async () => {
    mockLearning.mockResolvedValue(attemptsFixture([late]));
    return { ...response, snapshot: { ...response.snapshot, attempts: remote } };
  }).mockImplementationOnce(async (_url, opts: SyncRequest) => ({
    ...response, accepted: (opts.body.events as { clientEventId: string }[]).map(e => e.clientEventId),
    snapshot: { ...response.snapshot, attempts: remote },
  }));
  const sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(true);
  expect(mockRequest.mock.calls[1][1].body.events).toEqual([
    expect.objectContaining({ type: 'attempt.add', clientEventId: expect.any(String), attempt: wireAttempt(late) }),
  ]);
  expect((await mockLearning()).attempts).toHaveLength(1000);
  expect(lastRecord().outbox).toEqual([]);
});

test('P0 malformed multiplicity shadow fails closed without replay or overwriting durable state', async () => {
  const disk = savedOwner('test', []);
  const malformed = JSON.stringify({ ...disk, shadow: { ...disk.shadow, attemptCounts: { invalid: 1234 } } });
  mockGet.mockResolvedValueOnce(malformed);
  const sync = loadSync();
  await expect(sync.flush({ pull: true })).resolves.toBe(false);
  expect(sync.getSyncStatus()).toMatchObject({ ready: false, error: 'storage-read' });
  expect(mockSet).not.toHaveBeenCalled();
  expect(mockRequest).not.toHaveBeenCalled();
});
