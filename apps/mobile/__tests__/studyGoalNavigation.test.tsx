import React from 'react';
import { Linking } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import App from '../App';
import { pushOpenPath } from '../src/push/pushLogic';
import { HomeScreen } from '../src/screens/HomeScreen';
import { TabBar } from '../src/shell/TabBar';

let mockPushNavigate: (route: string) => void;
jest.mock('react-native-webrtc', () => ({ RTCView: 'RTCView' }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: 'SafeAreaProvider',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../src/screens/HomeScreen', () => ({ HomeScreen: () => null }));
jest.mock('../src/screens/RemoteScreen', () => ({ RemoteScreen: () => null }));
jest.mock('../src/practice/PracticeScreen', () => ({ PracticeScreen: () => null }));
jest.mock('../src/shell/TabBar', () => ({ TabBar: () => null }));
jest.mock('../src/shell/TabStudyBar', () => ({ TabStudyBar: () => null }));
jest.mock('../src/shell/AccountNotice', () => ({ AccountNotice: () => null, useAccountNotice: () => ({}) }));
jest.mock('../src/shell/ServiceNotice', () => ({ ServiceNotice: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('../src/update/UpdateLayer', () => ({ UpdateLayer: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('../src/update/start', () => ({ setUpdatePath: jest.fn(), startUpdates: () => () => undefined }));
jest.mock('../src/push/PushPromptCard', () => ({ PushBanner: () => null }));
jest.mock('../src/push/pushWiring', () => ({
  openAnnouncementFromDeepLink: jest.fn(),
  startPushWiring: (navigate: typeof mockPushNavigate) => {
    mockPushNavigate = navigate;
    return () => undefined;
  },
}));
jest.mock('../src/auth/deleteAccount', () => ({ isDeletingAccount: () => false, resumeDeleteCleanup: async () => undefined }));
jest.mock('../src/auth/session', () => ({
  currentUser: () => null,
  onAccountLocked: () => () => undefined,
  session: { info: async () => null, onUserChange: () => () => undefined },
}));
jest.mock('../src/sync/syncEngine', () => ({ startAccountSync: () => () => undefined }));
jest.mock('../src/audio/appAudio', () => ({ playSfx: jest.fn(), triggerHaptic: jest.fn(), startAppAudio: () => () => undefined }));
jest.mock('../src/lesson/studyReminders', () => ({ startStudyReminders: () => () => undefined }));
jest.mock('../src/lesson/useStudyTimer', () => ({ useStudyTimer: () => undefined }));
jest.mock('../src/friends/useIncomingCall', () => ({ useIncomingCall: () => ({}) }));
jest.mock('../src/content/useContentRelease', () => ({ useContentRelease: jest.fn() }));

let tree: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => tree?.unmount());
  jest.restoreAllMocks();
});

test('App chuyển Học từ URL nguội, nhận lại cùng hash khi đang ở Học, và nhận đường dẫn push từ tab khác', async () => {
  let follow: (event: { url: string }) => void = () => undefined;
  jest.spyOn(Linking, 'addEventListener').mockImplementation((_event, handler) => {
    follow = handler;
    return { remove() {} } as ReturnType<typeof Linking.addEventListener>;
  });
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue('becutit://app/#ct-week-sum');
  await act(async () => { tree = create(<App />); });
  const home = () => tree!.root.findByType(HomeScreen);
  const tab = () => tree!.root.findByType(TabBar);
  expect(home().props.hash).toBe('#ct-week-sum');
  act(() => home().props.onGoalDismissed());
  expect(home().props.hash).toBeUndefined();
  act(() => follow({ url: 'becutit://app/#ct-week-sum' }));
  expect(home().props.hash).toBe('#ct-week-sum');
  act(() => home().props.onGoalDismissed());
  act(() => tab().props.onSelect('luyen-tap'));
  expect(tab().props.active).toBe('luyen-tap');
  const path = pushOpenPath({ type: 'announcement', path: '/#ct-reminder' });
  expect(path).toBe('/#ct-reminder');
  act(() => mockPushNavigate(path!));
  expect(tab().props.active).toBe('hoc');
  expect(home().props.hash).toBe('#ct-reminder');
  act(() => home().props.onGoalDismissed());
  act(() => home().props.onOpenRoute('/?source=app#ct-goal'));
  expect(home().props.hash).toBe('#ct-goal');
});
