import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const key = 'cutit_rn_sync_v1';
const event = {
  type: 'attempt.add', clientEventId: '33333333-3333-4333-8333-333333333333',
  at: '2026-12-28T00:00:00.000Z',
  attempt: { skill: 'drill', correct: false, at: '2026-12-28T00:00:00.000Z' },
};
const profile = { onboarded: false, level: 1, goal: null, nativeLang: 'en', dialect: 'north' };
const preferences = { voiceId: 'north', speed: 1, dialect: 'north', correctionLevel: 'gentle', persona: 'tutor', uiLanguage: 'vi' };
const device = { persona: 'tutor', correctionLevel: 'gentle', uiLanguage: 'vi' };
const emptyLearning = () => ({
  srs: {}, studySecondsByDay: {}, xpByDay: {}, attempts: [], lessons: {}, testedOut: {},
  badges: [], badgeMeta: {}, knownAt: {}, toneWeek: null, lessonsDone: 0, freezes: 0,
  frozenDays: [], drafts: {}, mistakes: [], toneStats: {},
});
const original = () => ({
  owner: 'guest-a', outbox: [event],
  shadow: { profile, preferences, srs: {}, activity: {}, consents: [], attemptCursor: null },
  progressShadow: { xpByDay: {}, lessons: {}, testedOut: [], badges: [], scalars: '[0,0,10]' },
  lastSyncAt: null,
});
const snapshot = (userId: string, accepted: string[] = []) => ({
  accepted, duplicates: [], snapshot: {
    userId, srs: [], activity: {}, xp: { byDay: {} }, lessons: [], achievements: [], attempts: [], consents: [],
  },
});
let mockState = emptyLearning();
let mockStored = JSON.stringify(original());
const mockRetentionStorage=new Map<string,string>();
let mockUser: { userId: string; kind: 'guest' | 'account'; recoveryCode: null; providers: [] } =
  { userId: 'guest-a', kind: 'guest', recoveryCode: null, providers: [] };
const mockCurrent = jest.fn(async () => mockUser);
const mockRequest = jest.fn();
const mockMerge = jest.fn(async (_ticket: string, _strategy: string) => {
  mockUser = { userId: 'account-b', kind: 'account', recoveryCode: null, providers: [] };
  return { userId: mockUser.userId };
});
const mockLogin = jest.fn(async (_username: string, _password: string) => {
  mockUser = { userId: 'account-b', kind: 'account', recoveryCode: null, providers: [] };
  return { userId: mockUser.userId };
});
const mockGetToken = jest.fn(async (owner: { userId: string; kind: string }) => {
  if (owner.userId !== mockUser.userId || owner.kind !== mockUser.kind) throw new Error('wrong owner');
  return 'fixture-token';
});
const mockReset = jest.fn();
jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator', Keyboard: { dismiss: jest.fn() },
  Linking: { openURL: jest.fn() }, Platform: { OS: 'android' },
  Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text',
  TextInput: 'TextInput', View: 'View', StyleSheet: { create: (styles: object) => styles },
  AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
}));
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Path: 'Path' }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: async (k: string) => k === key ? mockStored : mockRetentionStorage.get(k)??null,
  setItem: async (k: string, value: string) => { if (k === key) mockStored = value; else mockRetentionStorage.set(k,value); },
}));
jest.mock('@vietlearning/api-client', () => ({ request: (...args: unknown[]) => mockRequest(...args) }));
jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => device, useDeviceSettings: () => device,
  readDeviceSettings: async () => device, applySyncedDeviceSettings: async (patch:object) => {mockRetentionStorage.set('cutit_rn_device_settings',JSON.stringify({...device,...patch}));},
  subscribeDeviceSettingsChanges: () => () => {},
}));
jest.mock('../src/audio/playSample', () => ({
  getSpeechPreferences: async () => ({ dialect: 'north', voiceId: 'north', speed: 1 }),
  getCachedSpeechPreferences: () => ({ dialect: 'north', voiceId: 'north', speed: 1 }),
  setSpeechPreferences: () => undefined, subscribeSpeechPreferences: () => () => undefined,
}));
jest.mock('../src/lesson/learningStore', () => ({
  subscribeLearningChanges: () => () => {}, retryLearningSave: async () => {},
  waitForLearningHydration: async () => mockState,
  applySyncedLearningState: async (fn: (state: typeof mockState) => typeof mockState) => { mockState = fn(mockState); },
  resetLearningState: () => mockReset(),
}));
jest.mock('../src/auth/accountExport', () => ({ clearAccountExports: async () => {} }));
jest.mock('../src/auth/localAccountData', () => ({ clearLocalAccountData: async () => {} }));
jest.mock('../src/chat/historyStore', () => ({ clearLocalChatHistory: async () => {} }));
jest.mock('../src/auth-ui/AuthHero', () => ({ AuthHero: 'AuthHero' }));
jest.mock('../src/auth-ui/AuthParts', () => ({
  AuthButton: 'AuthButton', AuthCard: 'AuthCard', AuthField: 'AuthField',
  AuthMessage: 'AuthMessage', AuthPasswordField: 'AuthPasswordField',
  authStyles: {}, fonts: {},
}));
jest.mock('../src/auth-ui/ForgotPasswordForm', () => ({ BackupCode: 'BackupCode', ForgotPasswordForm: 'ForgotPasswordForm' }));
jest.mock('../src/auth/session', () => ({
  AuthError: Error, authErrorMessage: () => 'Error', currentUser: () => mockCurrent(),
  isGoogleSignInAvailable: () => true, register: jest.fn(), login: (...args: [string,string]) => mockLogin(...args),
  checkAuth: jest.fn(), logout: jest.fn(), mergeAccount: (...args: [string,string]) => mockMerge(...args),
  signInWithGoogle: async () => ({ status: 'needs_merge', mergeTicket: 'synthetic-ticket' }),
  session: { info: async () => mockUser, blockedReason: () => null, getUserToken: (owner: { userId: string; kind: string }) => mockGetToken(owner),
    onUserChange: () => () => {}, logout: async () => {}, getToken: jest.fn() },
}));

let renderer: ReactTestRenderer | undefined;
let LoginScreen: typeof import('../src/screens/LoginScreen').LoginScreen;
let sync: typeof import('../src/sync/syncEngine');
async function tap(id: string) {
  const button = renderer!.root.findAllByProps({ testID: id })[0];
  await act(async () => {
    button.props.onPress();
    await new Promise<void>(r => setImmediate(r));
    await new Promise<void>(r => setImmediate(r));
  });
}
// Nạp lại cả màn lẫn engine như mở lại app: engine chỉ đọc dữ liệu đã lưu một lần, ngay khi bấm Google.
async function openMergeDialog() {
  jest.doMock('react', () => React);
  jest.isolateModules(() => {
    LoginScreen = require('../src/screens/LoginScreen').LoginScreen;
    sync = require('../src/sync/syncEngine');
  });
  await act(async () => { renderer = create(<LoginScreen />); await new Promise<void>(r => setImmediate(r)); });
  await tap('login-google');
  expect(renderer!.root.findAllByProps({ testID: 'google-merge-keep' }).length).toBeGreaterThan(0);
}
beforeEach(async () => {
  jest.clearAllMocks();
  mockState = emptyLearning();
  mockStored = JSON.stringify(original());
  mockRetentionStorage.clear();
  mockReset.mockImplementation(async()=>{mockState=emptyLearning();mockRetentionStorage.set('cutit_rn_learning_v1',JSON.stringify(mockState));});
  mockUser = { userId: 'guest-a', kind: 'guest', recoveryCode: null, providers: [] };
  mockCurrent.mockImplementation(async () => mockUser);
  mockRequest.mockImplementation(async (_path, options) => {
    await options.getToken();
    return snapshot(mockUser.userId, options.body.events.map((item: {clientEventId: string}) => item.clientEventId));
  });
  await openMergeDialog();
});
afterEach(async () => { await act(async () => { renderer?.unmount(); renderer = undefined; }); sync.stopAccountSync(); });

test('Giữ tiến độ: a failed real sync must not invoke merge or clear the original pending event', async () => {
  mockRequest.mockRejectedValueOnce(Object.assign(new Error('offline'), { kind: 'offline' }));
  await tap('google-merge-keep');
  expect(mockMerge).not.toHaveBeenCalled();
  expect(JSON.parse(mockStored)).toMatchObject({ owner: 'guest-a', outbox: [event] });
  expect(renderer!.root.findAllByProps({ testID: 'google-merge-keep' }).length).toBeGreaterThan(0);
});

test('Giữ tiến độ: same guest with acknowledged queue merges then pulls target', async () => {
  await tap('google-merge-keep');
  expect(mockMerge).toHaveBeenCalledWith('synthetic-ticket', 'merge');
  expect(mockRequest).toHaveBeenCalledTimes(2);
  expect(JSON.parse(mockStored)).toMatchObject({ owner: 'account-b', outbox: [], replacePending: false });
});

test('Bỏ tiến độ: explicit discard remains a separate confirmed choice without old queue transfer', async () => {
  await tap('google-merge-discard');
  expect(mockMerge).toHaveBeenCalledWith('synthetic-ticket', 'discard_device');
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(mockRequest.mock.calls[0][1].body.events).toEqual([]);
  expect(JSON.parse(mockStored)).toMatchObject({ owner: 'account-b', outbox: [], replacePending: false });
});

test('Giữ tiến độ: a different session before merge never uploads old owner or consumes ticket', async () => {
  mockUser = { userId: 'account-x', kind: 'account', recoveryCode: null, providers: [] };
  await tap('google-merge-keep');
  expect(mockMerge).not.toHaveBeenCalled();
  expect(mockRequest).not.toHaveBeenCalled();
  expect(JSON.parse(mockStored)).toMatchObject({ owner: 'guest-a', outbox: [event] });
  expect(renderer!.root.findAllByProps({ testID: 'google-merge-keep' }).length).toBeGreaterThan(0);
});

test('Giữ tiến độ: failedEvents are still unsent; a successful pull cannot discard them', async () => {
  // The initial Google action now calls signInKeepingLocal and loads storage.
  // Seed before a fresh module/screen, matching an actual cold app start.
  await act(async () => { renderer?.unmount(); renderer = undefined; });
  sync.stopAccountSync();
  mockStored = JSON.stringify({ ...original(), outbox: [], failedEvents: [event] });
  await openMergeDialog();
  expect(sync.getSyncStatus()).toMatchObject({ ready: true, pending: 0, failed: 1 });
  mockRequest.mockClear();
  await tap('google-merge-keep');
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(mockRequest.mock.calls[0][1].body.events).toEqual([]);
  expect(mockMerge).not.toHaveBeenCalled();
  expect(JSON.parse(mockStored)).toMatchObject({ owner: 'guest-a', outbox: [], failedEvents: [event] });
  expect(renderer!.root.findAllByProps({ testID: 'google-merge-keep' }).length).toBeGreaterThan(0);
  // The independent locked switch guard must also refuse a caller bypassing the UI.
  await expect(sync.pullAndReplace(() => mockMerge('synthetic-ticket', 'merge'),
    { expectedGuestId: 'guest-a', requireFlushed: true })).rejects.toMatchObject({ kind: 'sync-pending' });
  expect(mockMerge).not.toHaveBeenCalled();
  expect(JSON.parse(mockStored)).toMatchObject({ owner: 'guest-a', outbox: [], failedEvents: [event] });
});

test('Giữ tiến độ: local mutation between acknowledged pull and switch lock prevents merge', async () => {
  mockCurrent.mockImplementationOnce(async () => mockUser).mockImplementationOnce(async () => {
    mockState = { ...mockState, xpByDay: { '2026-12-28': 25 } };
    return mockUser;
  });
  await tap('google-merge-keep');
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(mockMerge).not.toHaveBeenCalled();
  expect(JSON.parse(mockStored)).toMatchObject({ owner: 'guest-a' });
  expect(mockState.xpByDay).toEqual({ '2026-12-28': 25 });
  expect(renderer!.root.findAllByProps({ testID: 'google-merge-keep' }).length).toBeGreaterThan(0);
});

test('ticket from guest A is not transferable to another guest B even for discard', async () => {
  mockUser = { userId: 'guest-b', kind: 'guest', recoveryCode: null, providers: [] };
  await tap('google-merge-discard');
  expect(mockMerge).not.toHaveBeenCalled();
  expect(mockRequest).not.toHaveBeenCalled();
  expect(JSON.parse(mockStored)).toMatchObject({ owner: 'guest-a', outbox: [event] });
});

test('a local edit while the merge is in flight is quarantined instead of overwritten by the new account pull', async () => {
  mockMerge.mockImplementationOnce(async () => {
    mockState = { ...mockState, xpByDay: { '2026-12-28': 15 } };
    mockUser = { userId: 'account-b', kind: 'account', recoveryCode: null, providers: [] };
    return { userId: mockUser.userId };
  });
  await tap('google-merge-keep');
  expect(mockMerge).toHaveBeenCalledTimes(1);
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(JSON.parse(mockStored)).toMatchObject({ owner: 'guest-a', ownerConflict: true, outbox: [] });
  expect(mockState.xpByDay).toEqual({ '2026-12-28': 15 });
  expect(renderer!.root.findAllByProps({ testID: 'google-merge-keep' }).length).toBeGreaterThan(0);
});

async function passwordLogin() {
  // Rời hộp gộp của Google (beforeEach mở sẵn) rồi đăng nhập bằng mật khẩu.
  const cancel = renderer!.root.findAll(n => String(n.type) === 'AuthButton' && n.props.label === 'Hủy')[0];
  await act(async () => { cancel.props.onPress(); });
  await act(async () => { renderer!.root.findAllByProps({ testID: 'login-username' })[0].props.onChangeText('ban_hoc'); });
  await act(async () => { renderer!.root.findAllByProps({ testID: 'login-password' })[0].props.onChangeText('mat-khau-dai-1'); });
  await tap('login-submit');
}

test('mật khẩu: máy đã có tiến độ thì hỏi trước, chưa đăng nhập; chọn gộp mới đăng nhập và mang tiến độ theo', async () => {
  mockState = { ...mockState, xpByDay: { '2026-12-28': 25 } };
  await passwordLogin();
  expect(mockLogin).not.toHaveBeenCalled();
  expect(renderer!.root.findAllByProps({ testID: 'local-merge-discard' }).length).toBeGreaterThan(0);
  await tap('local-merge-keep');
  expect(mockLogin).toHaveBeenCalledWith('ban_hoc', 'mat-khau-dai-1');
  expect(mockRequest.mock.calls.flatMap(call => call[1].body.events)).toContainEqual(expect.objectContaining({ type: 'xp.add', amount: 25, day: '2026-12-28' }));
  expect(JSON.parse(mockStored)).toMatchObject({ owner: 'account-b' });
  expect(renderer!.root.findAllByProps({ testID: 'login-status' }).length).toBeGreaterThan(0);
});

test('mật khẩu: máy chưa có tiến độ và hàng đợi đã ACK thì đăng nhập thẳng, không hỏi', async () => {
  await expect(sync.flush({pull:true})).resolves.toBe(true);
  expect(sync.getSyncStatus()).toMatchObject({pending:0,failed:0});
  await passwordLogin();
  expect(renderer!.root.findAllByProps({ testID: 'local-merge-keep' })).toHaveLength(0);
  expect(mockLogin).toHaveBeenCalledTimes(1);
  expect(JSON.parse(mockStored)).toMatchObject({ owner: 'account-b', outbox: [] });
});

test('mật khẩu: queue-only chưa gửi vẫn phải hỏi, không tự chọn bỏ', async()=>{
  expect(sync.getSyncStatus()).toMatchObject({pending:1,failed:0});
  await passwordLogin();
  expect(mockLogin).not.toHaveBeenCalled();
  expect(renderer!.root.findAllByProps({testID:'local-merge-keep'}).length).toBeGreaterThan(0);
  expect(JSON.parse(mockStored)).toMatchObject({owner:'guest-a',outbox:[event]});
});
