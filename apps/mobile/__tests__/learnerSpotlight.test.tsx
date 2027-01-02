import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { BackHandler, View } from 'react-native';
import appPages from '../../../packages/content/src/data/app-pages.json';
import { pageTourId, PAGE_TOUR_IDS } from '../src/shell/pageTourId';
import { markTourSeen, readTourSeen, TOUR_KEY, tourKey } from '../src/shell/tourFlags';
import {
  dismissActiveTour,
  placeTourTip,
  setTourLesson,
  setTourTargetScroller,
  spotlightBox,
  tourTarget,
  type TourScroller,
  type TourTargetId,
} from '../src/shell/tourTargets';
import type { Tour } from '../src/shell/tourConfig';
import { HomeTour, PageTour, TourOverlay } from '../src/shell/WelcomeIntro';
import { GuidePage } from '../src/more/HelpPages';

const mockStore = new Map<string, string>();
let mockStorageThrow = false;

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => {
      if (mockStorageThrow) throw new Error('storage-read-error');
      return mockStore.get(key) ?? null;
    },
    setItem: async (key: string, value: string) => {
      if (mockStorageThrow) throw new Error('storage-write-error');
      mockStore.set(key, value);
    },
  },
}));

jest.mock('react-native-svg', () => {
  const ReactLib = require('react');
  const stub = (name: string) => (props: Record<string, unknown>) => ReactLib.createElement(name, props, props.children);
  return {
    __esModule: true,
    default: stub('Svg'),
    Svg: stub('Svg'),
    Path: stub('Path'),
    Rect: stub('Rect'),
    Circle: stub('Circle'),
    Line: stub('Line'),
  };
});

jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: 'vi', reducedMotion: false, listening: true, speaking: true, dailyGoal: 5 }),
  getDeviceSettings: () => ({ uiLanguage: 'vi', reducedMotion: false, listening: true, speaking: true, dailyGoal: 5 }),
  updateDeviceSettings: async () => undefined,
  useReduceMotion: () => false,
}));

jest.mock('../src/content/source', () => ({
  contentRevision: () => 0,
  subscribeContent: () => () => undefined,
}));

jest.mock('../src/auth/session', () => ({
  session: {
    info: async () => null,
    onUserChange: () => () => undefined,
  },
}));

jest.mock('../src/friends/SocialRoutes', () => ({
  useSocialChatAvailable: () => false,
}));

jest.mock('../src/lesson/DailyQuestReview', () => ({
  DAILY_QUEST_PREVIEW: false,
  DailyQuestReview: () => null,
}));

const registeredIds: TourTargetId[] = [];
const cleanups: Array<() => void> = [];
let tree: ReactTestRenderer | undefined;

function mountTarget(id: TourTargetId, box: { x: number; y: number; width: number; height: number }) {
  registeredIds.push(id);
  tourTarget(id)({
    measureInWindow(cb: (x: number, y: number, width: number, height: number) => void) {
      cb(box.x, box.y, box.width, box.height);
    },
  });
}

function textOf(node: ReactTestInstance | unknown): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'object' && 'children' in (node as { children?: unknown[] })) {
    return textOf((node as { children?: unknown[] }).children);
  }
  return '';
}

function findByTestID(root: ReactTestInstance, id: string): ReactTestInstance | undefined {
  return root.findAll(node => node.props?.testID === id)[0];
}

async function flush(ms = 0) {
  await act(async () => {
    if (ms > 0) jest.advanceTimersByTime(ms);
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
}

const sampleTour: Tour = {
  id: 'ban-be',
  steps: [
    { target: 'friends-compete', title: 'Thi đua', copy: 'Không có trên màn này' },
    { target: 'friends-find', title: 'Tìm bạn', copy: 'Nội dung bước một' },
    { target: 'friends-inbox', title: 'Tin nhắn', copy: 'Nội dung bước hai' },
  ],
};

beforeEach(() => {
  // Giữ lịch xử lý của React khi dùng timer giả cho hướng dẫn.
  jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'setImmediate'] });
  mockStore.clear();
  mockStorageThrow = false;
  // MockNativeMethods.measureInWindow trong @react-native/jest-preset là jest.fn() không gọi callback.
  jest
    .spyOn(
      View.prototype as unknown as {
        measureInWindow: (cb: (x: number, y: number, width: number, height: number) => void) => void;
      },
      'measureInWindow',
    )
    .mockImplementation(cb => {
      cb(0, 0, 750, 1334);
    });
});

afterEach(async () => {
  if (tree) {
    await act(async () => tree?.unmount());
    tree = undefined;
  }
  while (registeredIds.length) tourTarget(registeredIds.pop()!)(null);
  while (cleanups.length) cleanups.pop()!();
  setTourLesson(undefined);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('pageTourId chỉ khớp đúng 10 màn được hỗ trợ và bỏ query/hash', () => {
  for (const id of PAGE_TOUR_IDS) {
    expect(pageTourId(`/${id}`)).toBe(id);
  }
  expect(pageTourId('/luyen-tap-chung/')).toBe('luyen-tap-chung');
  expect(pageTourId('/on-tap?screenTour=1')).toBe('on-tap');
  expect(pageTourId('/bai-hoc/u0al1')).toBe('bai-hoc');
  expect(pageTourId('/bai-hoc/u0al1?screenTour=1')).toBe('bai-hoc');

  for (const blocked of ['/', '/goi-thoai', '/goi/1', '/tin-nhan/1', '/kiem-tra/u1', '/dang-nhap', '/bat-dau', '/dieu-khoan']) {
    expect(pageTourId(blocked)).toBeUndefined();
  }
});

test('tourFlags giữ khóa cũ cho màn Học, khóa riêng cho từng màn và an toàn khi lỗi bộ nhớ', async () => {
  expect(tourKey('hoc')).toBe(TOUR_KEY);
  expect(TOUR_KEY).toBe('cutit_rn_tour_seen');
  expect(tourKey('on-tap')).toBe('cutit_rn_tour_on-tap');

  expect(await readTourSeen('on-tap')).toBe(false);
  await markTourSeen('on-tap');
  expect(mockStore.get('cutit_rn_tour_on-tap')).toBe('1');
  expect(await readTourSeen('on-tap')).toBe(true);
  expect(await readTourSeen('phat-am')).toBe(false);

  mockStorageThrow = true;
  expect(await readTourSeen('phat-am')).toBe(true);
  await expect(markTourSeen('phat-am')).resolves.toBeUndefined();
});

test('spotlightBox và placeTourTip khớp hình học của web', () => {
  expect(spotlightBox({ x: 1, y: 488, width: 60, height: 62 }, { x: 0, y: 0, width: 320, height: 542 }))
    .toEqual({ x: 0, y: 483, width: 66, height: 59 });
  expect(spotlightBox({ x: 0, y: 700, width: 55, height: 44 }, { x: 0, y: 0, width: 320, height: 542 })).toBeNull();

  // Tab sát đáy: hộp chữ nằm ngay trên vùng sáng.
  expect(placeTourTip({ x: 0, y: 0, width: 320, height: 542 }, { x: 190, y: 484, width: 66, height: 58 }, { width: 330, height: 180 }))
    .toEqual({ x: 10, y: 292, width: 300, height: 180 });

  // Màn thấp (nằm ngang): giữ trong khung, cho cuộn.
  const low = placeTourTip({ x: 42, y: 72, width: 288, height: 254 }, { x: 80, y: 187, width: 60, height: 55 }, { width: 330, height: 260 });
  expect(low.x).toBe(52);
  expect(low.x + low.width).toBe(320);
  expect(low.y).toBeGreaterThanOrEqual(82);
  expect(low.y + low.height).toBeLessThanOrEqual(316);
  expect(low.height).toBeLessThan(260);

  // Desktop: đặt bên cạnh khi trên/dưới không đủ.
  expect(placeTourTip({ x: 0, y: 0, width: 1280, height: 700 }, { x: 40, y: 180, width: 200, height: 300 }, { width: 330, height: 230 }))
    .toEqual({ x: 252, y: 215, width: 330, height: 230 });

  // Overload cũ `{ top, bottom }` vẫn hoạt động.
  expect(placeTourTip({ top: 0, bottom: 600 }, { x: 20, y: 500, width: 80, height: 48 }, 160)).toBe(328);
});

test('TourOverlay không phủ tối và không ghi cờ khi đích thiếu hoặc kích thước 0', async () => {
  mountTarget('friends-find', { x: 20, y: 40, width: 0, height: 44 });
  const onClose = jest.fn();
  await act(async () => {
    tree = create(<TourOverlay tour={sampleTour} onClose={onClose} open={jest.fn()} />);
  });
  await flush(900);

  expect(findByTestID(tree!.root, 'learner-tour')).toBeUndefined();
  expect(tree!.root.findAllByType('Path' as never)).toHaveLength(0);
  expect(mockStore.get(tourKey('ban-be'))).toBeUndefined();
  expect(dismissActiveTour()).toBe(false);
});

test('TourOverlay bỏ qua bước thiếu đích, đếm đúng, điều hướng Tiếp/Quay lại, nền tối 80% và đóng bằng Back', async () => {
  mountTarget('friends-find', { x: 20, y: 80, width: 120, height: 48 });
  mountTarget('friends-inbox', { x: 160, y: 80, width: 120, height: 48 });
  const addBack = jest.spyOn(BackHandler, 'addEventListener');
  const onClose = jest.fn();

  await act(async () => {
    tree = create(<TourOverlay tour={sampleTour} onClose={onClose} open={jest.fn()} />);
  });

  expect(findByTestID(tree!.root, 'learner-tour')).toBeTruthy();
  const path = tree!.root.findByType('Path' as never);
  expect(path.props.fill).toBe('#000000');
  expect(path.props.fillOpacity).toBe(0.8);
  expect(mockStore.get(tourKey('ban-be'))).toBe('1');
  expect(textOf(findByTestID(tree!.root, 'spotlight-tip'))).toContain('Bước 1 / 2');
  expect(textOf(findByTestID(tree!.root, 'spotlight-tip'))).toContain('Tìm bạn');
  expect(addBack).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));

  await act(async () => findByTestID(tree!.root, 'tour-next')!.props.onPress());
  expect(textOf(findByTestID(tree!.root, 'spotlight-tip'))).toContain('Bước 2 / 2');
  expect(textOf(findByTestID(tree!.root, 'spotlight-tip'))).toContain('Tin nhắn');

  await act(async () => findByTestID(tree!.root, 'tour-back')!.props.onPress());
  expect(textOf(findByTestID(tree!.root, 'spotlight-tip'))).toContain('Bước 1 / 2');

  let handled = false;
  await act(async () => { handled = dismissActiveTour(); });
  expect(handled).toBe(true);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(dismissActiveTour()).toBe(false);
});

test('TourOverlay tự cuộn tới đích ngoài màn hình rồi trả lại vị trí cuộn khi đóng', async () => {
  let scrollY = 0;
  let targetY = 1800;
  const scrollTo = jest.fn((y: number) => {
    scrollY = y;
    targetY = 300;
  });
  const scroller: TourScroller = {
    scrollTo,
    getScrollY: () => scrollY,
    measureViewport: async () => ({ x: 0, y: 0, width: 750, height: 1334 }),
  };
  cleanups.push(setTourTargetScroller(['review-cards'], scroller));
  registeredIds.push('review-cards');
  tourTarget('review-cards')({
    measureInWindow(cb: (x: number, y: number, width: number, height: number) => void) {
      cb(20, targetY, 200, 48);
    },
  });

  const tour: Tour = { id: 'on-tap', steps: [{ target: 'review-cards', title: 'Thẻ ôn', copy: 'Ôn thẻ đến hạn' }] };
  await act(async () => {
    tree = create(<TourOverlay tour={tour} onClose={jest.fn()} open={jest.fn()} />);
  });
  await flush();
  expect(scrollTo).toHaveBeenCalled();
  expect(scrollTo.mock.calls[0][0]).toBeGreaterThan(0);

  await flush(200);
  expect(findByTestID(tree!.root, 'learner-tour')).toBeTruthy();

  await act(async () => findByTestID(tree!.root, 'tour-finish')!.props.onPress());
  expect(scrollTo).toHaveBeenLastCalledWith(0);
});

test('TourOverlay tạm dừng khi paused=true và không ghi cờ', async () => {
  mountTarget('friends-find', { x: 20, y: 80, width: 120, height: 48 });
  await act(async () => {
    tree = create(<TourOverlay tour={sampleTour} paused onClose={jest.fn()} open={jest.fn()} />);
  });
  await flush(500);
  expect(findByTestID(tree!.root, 'learner-tour')).toBeUndefined();
  expect(mockStore.get(tourKey('ban-be'))).toBeUndefined();
});

test('HomeTour đọc đủ 8 bước từ page-guide, xếp nút "?" trước bài đang mở và gắn hành động bài học', async () => {
  const boxes: Array<[TourTargetId, { x: number; y: number; width: number; height: number }]> = [
    ['tab:hoc', { x: 0, y: 1200, width: 120, height: 60 }],
    ['tab:luyen-tap', { x: 120, y: 1200, width: 120, height: 60 }],
    ['tab:cu-tit', { x: 240, y: 1200, width: 120, height: 60 }],
    ['tab:ban-be', { x: 360, y: 1200, width: 120, height: 60 }],
    ['tab:ho-so', { x: 480, y: 1200, width: 120, height: 60 }],
    ['home-map', { x: 20, y: 200, width: 220, height: 50 }],
    ['home-guide', { x: 620, y: 60, width: 44, height: 44 }],
    ['home-lesson', { x: 40, y: 400, width: 260, height: 48 }],
  ];
  for (const [id, box] of boxes) mountTarget(id, box);
  setTourLesson({ path: '/bai-hoc/u0al1', reveal: jest.fn() });

  const open = jest.fn();
  const onClose = jest.fn();
  const lines = appPages['page-guide'].vi.tourHome.split('\n');

  await act(async () => {
    tree = create(<HomeTour step={6} onClose={onClose} open={open} />);
  });
  await flush();

  expect(textOf(findByTestID(tree!.root, 'spotlight-tip'))).toContain('Bước 7 / 8');
  expect(textOf(findByTestID(tree!.root, 'spotlight-tip'))).toContain(lines[7].split(' | ')[0]);

  await act(async () => findByTestID(tree!.root, 'tour-next')!.props.onPress());
  await flush();

  expect(textOf(findByTestID(tree!.root, 'spotlight-tip'))).toContain('Bước 8 / 8');
  expect(textOf(findByTestID(tree!.root, 'spotlight-tip'))).toContain(lines[6].split(' | ')[0]);
  expect(findByTestID(tree!.root, 'tour-open-book')).toBeTruthy();

  await act(async () => findByTestID(tree!.root, 'tour-open-lesson')!.props.onPress());
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith('/bai-hoc/u0al1');
});

test('PageTour chỉ tự mở khi app cho phép và mở lại khi replay > 0', async () => {
  mountTarget('practice-review', { x: 20, y: 120, width: 220, height: 48 });
  await act(async () => {
    tree = create(<PageTour id="luyen-tap-chung" automatic open={jest.fn()} />);
  });
  await flush();
  expect(findByTestID(tree!.root, 'learner-tour')).toBeTruthy();
  expect(mockStore.get(tourKey('luyen-tap-chung'))).toBe('1');

  await act(async () => findByTestID(tree!.root, 'tour-finish')!.props.onPress());
  await act(async () => tree!.unmount());
  mockStore.delete(tourKey('luyen-tap-chung'));

  await act(async () => {
    tree = create(<PageTour id="luyen-tap-chung" open={jest.fn()} />);
  });
  await flush();
  expect(findByTestID(tree!.root, 'learner-tour')).toBeUndefined();

  await act(async () => {
    tree!.update(<PageTour id="luyen-tap-chung" replay={1} open={jest.fn()} />);
  });
  await flush();
  expect(findByTestID(tree!.root, 'learner-tour')).toBeTruthy();
});

test('GuidePage hiện danh sách Xem lại trên màn như web và điều hướng kèm cờ replay', async () => {
  const open = jest.fn();
  await act(async () => {
    tree = create(<GuidePage onBack={jest.fn()} open={open} />);
  });
  await flush();

  const toursSection = findByTestID(tree!.root, 'guide-tours');
  expect(toursSection).toBeTruthy();
  expect(textOf(toursSection)).toContain(appPages['page-guide'].vi.tourList);
  expect(findByTestID(tree!.root, 'guide-tour')).toBeUndefined();

  const expectedKeys = [
    'topicPath',
    'topicLesson',
    'topicPracticeHub',
    'topicReview',
    'topicToneLab',
    'topicSentence',
    'topicHonorific',
    'topicChat',
    'topicRoleplay',
    'topicInvite',
    'topicProfile',
  ];
  for (const key of expectedKeys) {
    expect(findByTestID(tree!.root, `guide-tour-${key}`)).toBeTruthy();
  }
  expect(textOf(findByTestID(tree!.root, 'guide-tour-topicInvite')!)).toContain('Bạn bè');

  await act(async () => findByTestID(tree!.root, 'guide-tour-topicPath')!.props.onPress());
  expect(open).toHaveBeenCalledWith('/?learnerTour=1');

  await act(async () => findByTestID(tree!.root, 'guide-tour-topicReview')!.props.onPress());
  expect(open).toHaveBeenCalledWith('/on-tap?screenTour=1');

  await act(async () => findByTestID(tree!.root, 'guide-tour-topicPracticeHub')!.props.onPress());
  expect(open).toHaveBeenCalledWith('/luyen-tap-chung?screenTour=1');
});
