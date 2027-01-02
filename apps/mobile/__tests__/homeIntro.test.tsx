import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { NativeModules } from 'react-native';
import { useHomeIntro } from '../src/shell/useHomeIntro';

const mockStore = new Map<string, string>();
const mockGetAllKeys = jest.fn(async () => [...mockStore.keys()]);
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getAllKeys: () => mockGetAllKeys(),
    getItem: async (key: string) => mockStore.get(key) ?? null,
    setItem: async (key: string, value: string) => { mockStore.set(key, value); },
    removeItem: async (key: string) => { mockStore.delete(key); },
  },
}));

// Chỉ cần `dayKey`; phiên thật đòi địa chỉ Gateway ngay khi nạp.
jest.mock('../src/auth/session', () => ({ session: {} }));

type Intro = ReturnType<typeof useHomeIntro>;
let intro: Intro;
let tree: ReactTestRenderer | undefined;

function Probe(props: Parameters<typeof useHomeIntro>[0]) {
  intro = useHomeIntro(props);
  return null;
}

async function open(props: Partial<Parameters<typeof useHomeIntro>[0]> = {}) {
  await act(async () => { tree = create(<Probe ready hasProgress={false} onHome {...props} />); });
}

async function reopen(props?: Partial<Parameters<typeof useHomeIntro>[0]>) {
  await act(async () => tree?.unmount());
  await open(props);
}

const shown = () => ({ welcome: intro.welcome, tour: intro.tour, bubble: intro.bubble });

beforeEach(() => mockStore.clear());
afterEach(async () => { await act(async () => tree?.unmount()); tree = undefined; });

test('khách mới thấy màn chào, rồi hướng dẫn, rồi bong bóng như web', async () => {
  await open();
  expect(shown()).toEqual({ welcome: true, tour: undefined, bubble: null });
  await act(async () => intro.startTour());
  expect(shown()).toEqual({ welcome: false, tour: 0, bubble: null });
  await act(async () => intro.finishTour());
  expect(shown()).toEqual({ welcome: false, tour: undefined, bubble: 'intro' });
  await act(async () => intro.closeBubble());
  expect(shown()).toEqual({ welcome: false, tour: undefined, bubble: null });
});

test('lần mở sau chỉ còn lời nhắc, mỗi ngày một lần', async () => {
  await open();
  await act(async () => intro.startTour());
  await act(async () => intro.finishTour());
  await act(async () => intro.closeBubble());
  await reopen();
  expect(shown()).toEqual({ welcome: false, tour: undefined, bubble: 'reminder' });
  await reopen();
  expect(intro.bubble).toBeNull();
});

test('bong bóng giới thiệu chỉ hiện một lần dù người học chưa bấm Đã hiểu', async () => {
  await open();
  await act(async () => intro.startTour());
  await act(async () => intro.finishTour());
  expect(intro.bubble).toBe('intro');
  await reopen();
  expect(shown()).toEqual({ welcome: false, tour: undefined, bubble: 'reminder' });
});

test('đã xem hướng dẫn thì không quay về màn chào khi tiến độ chưa tải', async () => {
  await open();
  await act(async () => intro.startTour());
  await reopen({ hasProgress: false });
  expect(intro.welcome).toBe(false);
  expect(intro.tour).toBeUndefined();
});

test('chọn tài khoản ở màn chào rồi mở lại thì không tự mở hướng dẫn', async () => {
  await open();
  await act(async () => intro.leaveWelcome());
  expect(intro.tour).toBeUndefined();
  await reopen();
  expect(intro.welcome).toBe(false);
  expect(intro.tour).toBeUndefined();
  expect(intro.bubble).not.toBe('intro');
});

test('tắt app ngay khi màn chào đang mở vẫn tính là đã mở lần đầu', async () => {
  await open();
  expect(intro.welcome).toBe(true);
  await reopen();
  expect(intro.welcome).toBe(false);
  expect(intro.tour).toBeUndefined();
  expect(intro.bubble).not.toBe('intro');
});

test.each(['cutit_rn_welcome_seen', 'cutit_rn_tour_seen', 'cutit_rn_tour_ho-so', 'cutit_rn_learning_v1', 'cutit_rn_sync_v1'])('dữ liệu cũ %s ngăn tự mở dù không có tiến độ trong RAM', async key => {
  mockStore.set(key, '1');
  await open();
  expect(intro.welcome).toBe(false);
  expect(intro.tour).toBeUndefined();
  mockStore.delete(key);
  await reopen();
  expect(intro.welcome).toBe(false);
  expect(intro.tour).toBeUndefined();
  expect(intro.bubble).not.toBe('intro');
});

test('chờ đọc bộ nhớ và chỉ cho phép tour tự mở trên màn khởi động', async () => {
  let finishRead!: (keys: string[]) => void;
  mockGetAllKeys.mockImplementationOnce(() => new Promise(resolve => { finishRead = resolve; }));
  await open({ onHome: false, routeKey: '/ho-so' });
  expect(intro.autoPageTour).toBe(false);
  await act(async () => finishRead([]));
  expect(intro.autoPageTour).toBe(true);
  await act(async () => tree!.update(<Probe ready hasProgress={false} onHome={false} routeKey="/ban-be" />));
  expect(intro.autoPageTour).toBe(false);
  await act(async () => tree!.update(<Probe ready hasProgress={false} onHome={false} routeKey="/ho-so" />));
  expect(intro.autoPageTour).toBe(false);
  await reopen({ onHome: false, routeKey: '/ban-be' });
  expect(intro.autoPageTour).toBe(false);
});

test('phiên chỉ còn trong kho bảo mật cũng tính là đã dùng app', async () => {
  const previous = NativeModules.CuTitSecureStorage;
  NativeModules.CuTitSecureStorage = { get: async () => 'existing-session' };
  try {
    await open();
    expect(intro.welcome).toBe(false);
    expect(intro.tour).toBeUndefined();
  } finally {
    NativeModules.CuTitSecureStorage = previous;
  }
});

test('xem lại hướng dẫn mở được cả khi đã có tiến độ', async () => {
  await open({ hasProgress: true });
  await act(async () => intro.replayTour());
  expect(intro.tour).toBe(0);
});
