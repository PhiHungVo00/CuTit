import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';

type KeyboardCallback = () => void;

const mockPlatform: { OS?: 'android' | 'ios' } = { OS: 'android' };
const mockKeyboardListeners: Record<string, KeyboardCallback[]> = {};
const mockKeyboard: {
  addListener?: (name: string, cb: KeyboardCallback) => { remove: () => void };
} = {};

jest.mock('react-native', () => {
  return {
    Platform: mockPlatform,
    Keyboard: mockKeyboard,
    Pressable: 'Pressable',
    StyleSheet: {
      create: <T extends object>(styles: T): T => styles,
    },
    Text: 'Text',
    View: 'View',
  };
});

jest.mock('../src/i18n/messages', () => ({
  shellMessages: {
    useT: () => (key: string) => key,
  },
}));

jest.mock('../src/i18n', () => ({
  useUiLanguage: () => 'vi',
}));

jest.mock('../src/push/useUnreadBadge', () => ({
  useUnreadBadge: () => false,
}));

jest.mock('../src/ui/CuIcon', () => ({
  CuIcon: 'CuIcon',
}));

const { TabBar } = require('../src/shell/TabBar') as typeof import('../src/shell/TabBar');

const actEnvironment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean;
};

let consoleError: jest.SpyInstance;

const emitKeyboard = (event: 'keyboardDidShow' | 'keyboardDidHide') => {
  for (const cb of [...(mockKeyboardListeners[event] ?? [])]) {
    cb();
  }
};

beforeEach(() => {
  mockPlatform.OS = 'android';
  Object.keys(mockKeyboardListeners).forEach(key => {
    delete mockKeyboardListeners[key];
  });
  mockKeyboard.addListener = (name, cb) => {
    if (!mockKeyboardListeners[name]) mockKeyboardListeners[name] = [];
    mockKeyboardListeners[name].push(cb);
    return {
      remove: () => {
        mockKeyboardListeners[name] = (mockKeyboardListeners[name] ?? []).filter(
          item => item !== cb,
        );
      },
    };
  };
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  const log = console.error;
  consoleError = jest.spyOn(console, 'error').mockImplementation((message, ...args) => {
    if (!String(message).includes('react-test-renderer is deprecated')) log(message, ...args);
  });
});

afterEach(() => {
  consoleError.mockRestore();
  delete actEnvironment.IS_REACT_ACT_ENVIRONMENT;
});

test('trên Android ẩn TabBar khi bàn phím mở, hiện lại khi đóng và gỡ listener khi unmount', () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;

  act(() => {
    tree = ReactTestRenderer.create(
      <TabBar active="cu-tit" onSelect={jest.fn()} bottomInset={16} />,
    );
  });
  expect(tree.toJSON()).not.toBeNull();
  expect(mockKeyboardListeners.keyboardDidShow).toHaveLength(1);
  expect(mockKeyboardListeners.keyboardDidHide).toHaveLength(1);

  act(() => {
    emitKeyboard('keyboardDidShow');
  });
  expect(tree.toJSON()).toBeNull();

  act(() => {
    emitKeyboard('keyboardDidHide');
  });
  expect(tree.toJSON()).toMatchObject({
    type: 'View',
    props: { accessibilityRole: 'tablist' },
  });

  act(() => tree.unmount());
  expect(mockKeyboardListeners.keyboardDidShow).toHaveLength(0);
  expect(mockKeyboardListeners.keyboardDidHide).toHaveLength(0);
});

test('trên iOS giữ nguyên TabBar và không đăng ký listener bàn phím', () => {
  mockPlatform.OS = 'ios';
  let tree!: ReactTestRenderer.ReactTestRenderer;

  act(() => {
    tree = ReactTestRenderer.create(
      <TabBar active="cu-tit" onSelect={jest.fn()} bottomInset={16} />,
    );
  });
  expect(mockKeyboardListeners.keyboardDidShow).toBeUndefined();
  expect(mockKeyboardListeners.keyboardDidHide).toBeUndefined();
  expect(tree.toJSON()).toMatchObject({
    type: 'View',
    props: { accessibilityRole: 'tablist' },
  });

  act(() => tree.unmount());
});

test('chịu được mock react-native tối giản không có Keyboard.addListener hoặc Platform', () => {
  mockKeyboard.addListener = undefined;
  mockPlatform.OS = undefined;
  let tree!: ReactTestRenderer.ReactTestRenderer;

  act(() => {
    tree = ReactTestRenderer.create(<TabBar active="hoc" onSelect={jest.fn()} />);
  });
  expect(tree.toJSON()).toMatchObject({
    type: 'View',
    props: { accessibilityRole: 'tablist' },
  });

  act(() => tree.unmount());
});
