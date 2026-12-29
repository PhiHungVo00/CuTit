import type * as Sync from '../src/sync/syncEngine';
import type { SyncEvent } from '@vietlearning/contracts/api';

/** Học thử (khách) rồi vào tài khoản có sẵn: tiến độ trên máy phải đi đúng nơi người học chọn, không kẹt, không cộng hai lần. */
const KEY = 'cutit_rn_sync_v1';
const GUEST = 'guest-a';
const ACCOUNT = 'account-b';
type User = { userId: string; kind: 'guest' | 'account' };
type Remote = { xp: Record<string, number>; seen: Set<string>; lessons: string[]; frozen: string[]; attempts: object[]; progress: { lessonsDone: number; freezes: number; dailyGoal: number } | null };

const empty = () => ({
  srs: {}, studySecondsByDay: {}, xpByDay: {} as Record<string, number>, attempts: [] as object[],
  lessons: {} as Record<string, { best: number; times: number; at: string }>, testedOut: {}, badges: [], badgeMeta: {},
  knownAt: {}, toneWeek: null, lessonsDone: 0, freezes: 0, frozenDays: [] as string[], drafts: {}, mistakes: [], toneStats: {},
  pendingFreezeSpends: undefined as { ownerId: string; clientEventId: string; at: string; day: string }[] | undefined,
});
const learned = () => ({
  ...empty(), xpByDay: { '2026-12-28': 40 }, lessonsDone: 2, freezes: 1, frozenDays: ['2026-12-27'],
  lessons: { u1l1: { best: 0.9, times: 1, at: '2026-12-28T01:00:00.000Z' } },
  attempts: [{ skill: 'drill', correct: true, at: '2026-12-28T01:00:00.000Z', itemRef: 'x' }],
});
let mockState = empty();
let mockUser: User | null = null;
let mockBlocked: string | null = null;
let mockStored: string | null = null;
let mockOffline = false;
let mockChange: ((e: { reason: string; userId: string | null }) => void) | undefined;
let mockDevice: Record<string, unknown> = {};
let mockRemote: Record<string, Remote> = {};
const remote = (): Remote => ({ xp: {}, seen: new Set(), lessons: [], frozen: [], attempts: [], progress: null });

const mockRequest = jest.fn(async (_path: string, options: { getToken(): Promise<string>; body: { events: SyncEvent[] } }) => {
  await options.getToken();
  if (mockOffline) throw Object.assign(new Error('offline'), { kind: 'offline' });
  const userId = mockUser!.userId;
  const r = (mockRemote[userId] ??= remote());
  const accepted: string[] = [];
  const duplicates: string[] = [];
  for (const e of options.body.events) {
    if (r.seen.has(e.clientEventId)) { duplicates.push(e.clientEventId); continue; }
    r.seen.add(e.clientEventId);
    accepted.push(e.clientEventId);
    if (e.type === 'xp.add') r.xp[e.day] = (r.xp[e.day] ?? 0) + e.amount;
    if (e.type === 'lesson.progress') r.lessons.push(e.lessonId);
    if (e.type === 'day.mark' && e.freezeUsed) r.frozen.push(e.day);
    if (e.type === 'attempt.add') r.attempts.push(e.attempt);
    // Như Gateway: lần ghi mới thắng, không lấy số lớn hơn.
    if (e.type === 'progress.set') r.progress = { lessonsDone: e.lessonsDone, freezes: e.freezes, dailyGoal: e.dailyGoal };
  }
  return { accepted, duplicates, snapshot: {
    userId, srs: [], activity: {}, xp: { byDay: { ...r.xp } }, consents: [], achievements: [], attempts: [...r.attempts],
    lessons: r.lessons.map(lessonId => ({ lessonId, status: 'completed', bestScore: 90 })),
    dayFlags: { frozen: [...r.frozen], goalMet: [] }, progressState: r.progress ?? undefined,
  } };
});

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: async (k: string) => k === KEY ? mockStored : null,
  setItem: async (k: string, value: string) => { if (k === KEY) mockStored = value; },
}));
jest.mock('react-native', () => ({ AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } }));
jest.mock('@vietlearning/api-client', () => ({ request: (...args: Parameters<typeof mockRequest>) => mockRequest(...args) }));
jest.mock('@vietlearning/contracts/api', () => ({ SyncResponseSchema: {} }));
jest.mock('../src/auth/accountExport', () => ({ clearAccountExports: async () => {} }));
jest.mock('../src/auth/ownerDeletionCleanup', () => ({ markOwnerLearningCleanup: async () => {} }));
jest.mock('../src/auth/localAccountData', () => ({ clearLocalAccountData: async () => {} }));
jest.mock('../src/chat/historyStore', () => ({ clearLocalChatHistory: async () => {} }));
jest.mock('../src/auth/session', () => ({ session: {
  info: async () => mockUser, blockedReason: () => mockBlocked, getToken: async () => 'token', logout: async () => {},
  getUserToken: async (owner: User) => {
    if (owner.userId !== mockUser?.userId || owner.kind !== mockUser.kind) throw new Error('wrong owner');
    return 'token';
  },
  onUserChange: (cb: typeof mockChange) => { mockChange = cb; return () => { mockChange = undefined; }; },
} }));
jest.mock('../src/audio/playSample', () => ({
  getSpeechPreferences: async () => ({}), getCachedSpeechPreferences: () => ({ dialect: 'north', voiceId: 'v', speed: 1 }),
  setSpeechPreferences: () => undefined, subscribeSpeechPreferences: () => () => undefined,
}));
jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => mockDevice, readDeviceSettings: async () => mockDevice,
  applySyncedDeviceSettings: async (patch: object) => { mockDevice = { ...mockDevice, ...patch }; },
  subscribeDeviceSettingsChanges: () => () => undefined,
}));
jest.mock('../src/lesson/learningStore', () => ({
  subscribeLearningChanges: () => () => undefined, retryLearningSave: async () => undefined,
  resetLearningState: async () => undefined, settleOwnedFreezes: async () => 0,
  applySyncedLearningState: async (fn: (s: typeof mockState) => typeof mockState) => { mockState = fn(mockState); },
  waitForLearningHydration: async () => mockState,
}));

const load = (): typeof Sync => {
  let instance!: typeof Sync;
  jest.isolateModules(() => { instance = require('../src/sync/syncEngine'); });
  return instance;
};
const become = (user: User | null, reason = 'signed-in') => { mockUser = user; mockChange?.({ reason, userId: user?.userId ?? null }); };
const login = (extra: object = {}) => async () => { mockBlocked = null; become({ userId: ACCOUNT, kind: 'account' }); return { userId: ACCOUNT, ...extra }; };
const saved = () => JSON.parse(mockStored!);
const settle = async () => { for (let i = 0; i < 100; i++) await null; };

let sync: typeof Sync;
let stop: () => void;
beforeEach(async () => {
  mockRequest.mockClear();
  mockBlocked = null; mockOffline = false; mockStored = null; mockChange = undefined;
  mockDevice = { persona: 'be_cu_tit', correctionLevel: 'gentle', uiLanguage: 'vi', dailyGoal: 10 };
  mockState = empty();
  mockRemote = { [ACCOUNT]: { ...remote(), xp: { '2026-12-20': 100, '2026-12-28': 5 }, progress: { lessonsDone: 30, freezes: 2, dailyGoal: 20 } } };
  mockUser = { userId: GUEST, kind: 'guest' };
  sync = load();
  stop = sync.startAccountSync();
  expect(await sync.flush({ pull: true })).toBe(true);
  mockState = learned();
  expect(await sync.flush({ pull: true })).toBe(true);
  expect(saved()).toMatchObject({ owner: GUEST, ownerKind: 'guest', outbox: [] });
});
afterEach(() => stop());

test('học thử rồi đăng nhập: có tiến độ thì phải hỏi; máy trắng thì không', async () => {
  expect(await sync.needsLocalChoice()).toBe(true);
  mockState = empty();
  expect(await sync.needsLocalChoice()).toBe(false);
});

test('gộp: tiến độ máy lên tài khoản đúng một lần, không kẹt sync-owner', async () => {
  await sync.signInKeepingLocal(login(), 'merge');
  expect(sync.getSyncStatus()).toMatchObject({ error: null, pending: 0 });
  expect(saved()).toMatchObject({ owner: ACCOUNT, outbox: [] });
  expect(mockRemote[ACCOUNT].xp).toEqual({ '2026-12-20': 100, '2026-12-28': 45 });
  expect(mockRemote[ACCOUNT].lessons).toEqual(['u1l1']);
  expect(mockRemote[ACCOUNT].attempts).toHaveLength(1);
  expect(mockRemote[ACCOUNT].frozen).toEqual(['2026-12-27']);
  expect(mockState.xpByDay).toEqual({ '2026-12-20': 100, '2026-12-28': 45 });
  await sync.flush({ pull: true });
  expect(mockRemote[ACCOUNT].xp['2026-12-28']).toBe(45);
});

test('gộp: máy ít bài không ghi đè số bài và số băng của tài khoản nhiều bài', async () => {
  await sync.signInKeepingLocal(login(), 'merge');
  expect(mockRemote[ACCOUNT].progress).toEqual({ lessonsDone: 30, freezes: 2, dailyGoal: 20 });
  expect(mockState).toMatchObject({ lessonsDone: 30, freezes: 2 });
});

test('gộp: tài khoản ít bài hơn thì nhận số lớn hơn từ máy', async () => {
  mockRemote[ACCOUNT].progress = null;
  await sync.signInKeepingLocal(login(), 'merge');
  expect(mockRemote[ACCOUNT].progress).toMatchObject({ lessonsDone: 2, freezes: 1 });
});

test('gộp: sự kiện của khách chưa kịp gửi không bị cộng hai lần', async () => {
  mockOffline = true;
  mockState = { ...mockState, xpByDay: { '2026-12-28': 60 } };
  await sync.flush();
  expect(saved().outbox.length).toBeGreaterThan(0);
  mockOffline = false;
  await sync.signInKeepingLocal(login(), 'merge');
  expect(mockRemote[ACCOUNT].xp['2026-12-28']).toBe(65);
});

test('gộp: băng giữ chuỗi mang mã khách cũ không làm kẹt đồng bộ của tài khoản', async () => {
  mockState = { ...mockState, pendingFreezeSpends: [{ ownerId: GUEST, clientEventId: '88888888-8888-4888-8888-888888888888', at: '2026-12-28T00:00:00.000Z', day: '2026-12-27' }] };
  await sync.signInKeepingLocal(login(), 'merge');
  expect(sync.getSyncStatus().error).toBeNull();
  expect(mockState.pendingFreezeSpends).toBeUndefined();
  expect(mockRemote[ACCOUNT].frozen).toEqual(['2026-12-27']);
});

test('chỉ dùng tiến độ của tài khoản: không gửi gì của máy lên, máy nhận dữ liệu tài khoản', async () => {
  const before = JSON.stringify(mockRemote[ACCOUNT].xp);
  await sync.signInKeepingLocal(login(), 'replace');
  expect(JSON.stringify(mockRemote[ACCOUNT].xp)).toBe(before);
  expect(mockState.xpByDay).toEqual({ '2026-12-20': 100, '2026-12-28': 5 });
  expect(mockState.lessonsDone).toBe(30);
  expect(saved()).toMatchObject({ owner: ACCOUNT, outbox: [], replacePending: false });
});

test('sai mật khẩu: vẫn là khách, không đổi gì và học tiếp vẫn đồng bộ', async () => {
  await expect(sync.signInKeepingLocal(async () => { throw new Error('invalid_credentials'); }, 'replace')).rejects.toThrow('invalid_credentials');
  expect(saved().owner).toBe(GUEST);
  expect(saved().handover).toBeUndefined();
  expect(mockState.xpByDay).toEqual({ '2026-12-28': 40 });
  expect(await sync.flush({ pull: true })).toBe(true);
});

test('mất mạng ngay sau khi đăng nhập: không báo lỗi đăng nhập, có mạng thì tự gộp nốt', async () => {
  await sync.signInKeepingLocal(async () => { const r = await login()(); mockOffline = true; return r; }, 'merge');
  expect(mockState.xpByDay).toEqual({ '2026-12-28': 40 });
  mockOffline = false;
  expect(await sync.flush({ pull: true })).toBe(true);
  expect(mockRemote[ACCOUNT].xp['2026-12-28']).toBe(45);
});

test('tắt app giữa lúc đăng nhập và lúc đổi chủ: mở lại làm nốt, không kẹt và không mất tiến độ', async () => {
  let midway = '';
  await sync.signInKeepingLocal(async () => { midway = mockStored!; mockOffline = true; return login()(); }, 'replace');
  stop();
  mockStored = midway; // bản trên đĩa lúc app bị tắt: đã lưu lựa chọn, chưa biết tài khoản nào
  mockOffline = false;
  sync = load();
  stop = sync.startAccountSync();
  await settle();
  expect(await sync.flush({ pull: true })).toBe(true);
  // Không chứng minh được lựa chọn "bỏ" là cho tài khoản này thì giữ tiến độ.
  expect(mockRemote[ACCOUNT].xp['2026-12-28']).toBe(45);
  expect(saved().owner).toBe(ACCOUNT);
});

test('tài khoản chờ xóa: chưa trả lời thì không gửi gì; đồng ý khôi phục rồi mới gộp', async () => {
  const calls = mockRequest.mock.calls.length;
  await sync.signInKeepingLocal(login({ restorable: { deleteAt: '2027-01-10T00:00:00.000Z' } }), 'merge');
  await sync.flush({ pull: true });
  expect(mockRequest.mock.calls.length).toBe(calls);
  expect(sync.getSyncStatus().error).toBeNull();
  await sync.finishRestoredSignIn();
  expect(mockRemote[ACCOUNT].xp['2026-12-28']).toBe(45);
});

test('không khôi phục: tiến độ trên máy còn nguyên và theo phiên khách mới, kể cả khi đã chọn bỏ', async () => {
  await sync.signInKeepingLocal(login({ restorable: { deleteAt: '2027-01-10T00:00:00.000Z' } }), 'replace');
  become(null, 'signed-out');
  await settle();
  expect(mockState.xpByDay).toEqual({ '2026-12-28': 40 });
  become({ userId: 'guest-c', kind: 'guest' }, 'guest');
  expect(await sync.flush({ pull: true })).toBe(true);
  expect(mockRemote['guest-c'].xp).toEqual({ '2026-12-28': 40 });
  expect(mockRemote[ACCOUNT].xp).toEqual({ '2026-12-20': 100, '2026-12-28': 5 });
});

test('khách đã bị gộp ở máy khác: đăng nhập không hỏi và không cộng XP lần hai, kể cả sau khi mở lại app', async () => {
  const guest = mockRemote[GUEST];
  mockRemote[ACCOUNT].xp['2026-12-28'] += guest.xp['2026-12-28'];
  guest.seen.forEach(id => mockRemote[ACCOUNT].seen.add(id));
  mockBlocked = 'merged_elsewhere';
  become(null, 'merged-elsewhere');
  await settle();
  stop();
  mockBlocked = null;
  sync = load();
  stop = sync.startAccountSync();
  await settle();
  expect(await sync.needsLocalChoice()).toBe(false);
  await sync.signInKeepingLocal(login());
  expect(sync.getSyncStatus().error).toBeNull();
  expect(mockRemote[ACCOUNT].xp['2026-12-28']).toBe(45);
  expect(mockState.xpByDay['2026-12-28']).toBe(45);
});

test('nâng cấp khách thành tài khoản giữ nguyên mã: không tải lại dữ liệu', async () => {
  await sync.signInKeepingLocal(async () => { become({ userId: GUEST, kind: 'account' }); return { userId: GUEST }; }, 'merge');
  expect(await sync.flush({ pull: true })).toBe(true);
  expect(mockRemote[GUEST].xp['2026-12-28']).toBe(40);
  expect(saved()).toMatchObject({ owner: GUEST, ownerKind: 'account' });
});

test('dữ liệu của một TÀI KHOẢN giữ lại trên máy không bao giờ bị mang sang tài khoản khác', async () => {
  become({ userId: GUEST, kind: 'account' });
  await sync.flush({ pull: true });
  become(null, 'signed-out');
  await settle();
  expect(await sync.needsLocalChoice()).toBe(false);
  await sync.signInKeepingLocal(login());
  await sync.flush({ pull: true });
  expect(sync.getSyncStatus().error).toBe('sync-owner');
  expect(mockRemote[ACCOUNT].xp).toEqual({ '2026-12-20': 100, '2026-12-28': 5 });
});

describe('học khi chưa từng có phiên', () => {
  beforeEach(async () => {
    stop();
    mockUser = null;
    mockStored = null;
    mockState = empty();
    mockRemote = { [ACCOUNT]: mockRemote[ACCOUNT] };
    sync = load();
    stop = sync.startAccountSync();
    await settle();
    mockState = learned();
    // Mở lại app sau khi học: dấu "máy trắng lúc cài" phải còn.
    stop();
    sync = load();
    stop = sync.startAccountSync();
    await settle();
    expect(saved()).toMatchObject({ owner: null, freshUnowned: true });
  });

  test('đăng ký: tiến độ theo vào tài khoản mới, đăng xuất được, không kẹt sync-owner', async () => {
    await sync.signInKeepingLocal(async () => { become({ userId: 'new-1', kind: 'account' }); return { userId: 'new-1' }; }, 'merge');
    expect(sync.getSyncStatus()).toMatchObject({ error: null, pending: 0 });
    expect(mockRemote['new-1'].xp).toEqual({ '2026-12-28': 40 });
    expect(mockRemote['new-1'].progress).toMatchObject({ lessonsDone: 2 });
    expect(await sync.requestSignOut(false)).toBe(true);
  });

  test('đăng nhập: cũng hỏi trước như khách, gộp đúng một lần', async () => {
    expect(await sync.needsLocalChoice()).toBe(true);
    await sync.signInKeepingLocal(login(), 'merge');
    expect(sync.getSyncStatus().error).toBeNull();
    expect(mockRemote[ACCOUNT].xp['2026-12-28']).toBe(45);
  });

  test('app tự tạo khách sau khi mở lại: dữ liệu là của khách đó', async () => {
    become({ userId: 'guest-late', kind: 'guest' }, 'guest');
    expect(await sync.flush({ pull: true })).toBe(true);
    expect(mockRemote['guest-late'].xp).toEqual({ '2026-12-28': 40 });
  });
});
