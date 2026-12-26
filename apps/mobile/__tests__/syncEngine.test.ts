import type * as Sync from '../src/sync/syncEngine';

const key = 'cutit_rn_sync_v1';
const mockGet = jest.fn();
const mockSet = jest.fn();
const mockTokenInfo = jest.fn(async () => ({ userId: 'test' }));
const mockRequest = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: (...args: unknown[]) => mockGet(...args),
  setItem: (...args: unknown[]) => mockSet(...args),
}));
jest.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
}));
jest.mock('@vietlearning/api-client', () => ({ request: (...args: unknown[]) => mockRequest(...args) }));
jest.mock('@vietlearning/contracts/api', () => ({ SyncResponseSchema: {} }));
jest.mock('../src/auth/session', () => ({
  session: { info: () => mockTokenInfo(), onUserChange: () => () => undefined },
}));
jest.mock('../src/audio/playSample', () => {
  const prefs = { dialect: 'north', voiceId: 'north', speed: 1 };
  return {
    getSpeechPreferences: async () => prefs,
    getCachedSpeechPreferences: () => prefs,
    subscribeSpeechPreferences: () => () => undefined,
  };
});
jest.mock('../src/more/deviceSettings', () => {
  const settings = { persona: 'tutor', correctionLevel: 'gentle', uiLanguage: 'vi' };
  return {
    getDeviceSettings: () => settings,
    readDeviceSettings: async () => settings,
    subscribeDeviceSettingsChanges: () => () => undefined,
  };
});
jest.mock('../src/lesson/learningStore', () => ({
  subscribeLearningChanges: () => () => undefined,
  retryLearningSave: async () => undefined,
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
