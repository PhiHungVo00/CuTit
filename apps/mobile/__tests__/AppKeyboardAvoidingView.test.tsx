import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';

type KeyboardCallback = (event?: {
  endCoordinates?: { screenY?: number; height?: number };
}) => void;

const mockPlatform = { OS: 'android' as 'android' | 'ios' };
const mockKeyboardListeners: Record<string, KeyboardCallback[]> = {};
let mockFocusedInput: {
  measureInWindow: jest.Mock;
  measureLayout?: jest.Mock;
} | null = null;

jest.mock('react-native', () => {
  const { createElement, forwardRef } = require('react');
  return {
    Platform: mockPlatform,
    Dimensions: {
      get: () => ({ width: 400, height: 800 }),
    },
    Keyboard: {
      addListener: (name: string, cb: KeyboardCallback) => {
        if (!mockKeyboardListeners[name]) mockKeyboardListeners[name] = [];
        mockKeyboardListeners[name].push(cb);
        return {
          remove: () => {
            mockKeyboardListeners[name] = (mockKeyboardListeners[name] ?? []).filter(
              item => item !== cb,
            );
          },
        };
      },
    },
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    ScrollView: 'ScrollView',
    StyleSheet: {
      create: <T extends object>(styles: T): T => styles,
      flatten: (style: unknown) => {
        if (Array.isArray(style)) {
          return Object.assign({}, ...style.filter(Boolean));
        }
        return style && typeof style === 'object' ? style : {};
      },
    },
    TextInput: Object.assign(
      forwardRef((props: Record<string, unknown>, ref: unknown) =>
        createElement('TextInput', { ...props, ref }),
      ),
      {
        State: {
          currentlyFocusedInput: () => mockFocusedInput,
        },
      },
    ),
    View: 'View',
  };
});

const {
  AppKeyboardAvoidingScrollView,
  AppKeyboardAvoidingView,
  KeyboardAwareTextInput,
  computeAndroidKeyboardOverlap,
  computeScrollOffsetForFocusedInput,
} = require('../src/ui/AppKeyboardAvoidingView') as typeof import('../src/ui/AppKeyboardAvoidingView');

const actEnvironment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean;
};

let consoleError: jest.SpyInstance;

const emitKeyboard = (
  event: 'keyboardDidShow' | 'keyboardDidHide',
  payload?: { endCoordinates?: { screenY?: number; height?: number } },
) => {
  for (const cb of [...(mockKeyboardListeners[event] ?? [])]) {
    cb(payload);
  }
};

beforeEach(() => {
  jest.useFakeTimers();
  mockPlatform.OS = 'android';
  mockFocusedInput = null;
  Object.keys(mockKeyboardListeners).forEach(key => {
    delete mockKeyboardListeners[key];
  });
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  const log = console.error;
  consoleError = jest.spyOn(console, 'error').mockImplementation((message, ...args) => {
    if (!String(message).includes('react-test-renderer is deprecated')) log(message, ...args);
  });
});

afterEach(() => {
  jest.useRealTimers();
  consoleError.mockRestore();
  delete actEnvironment.IS_REACT_ACT_ENVIRONMENT;
});

test('computeAndroidKeyboardOverlap tính đúng phần chồng lấn và kẹp biên', () => {
  expect(
    computeAndroidKeyboardOverlap({
      containerBottom: 800,
      keyboardScreenY: 500,
      keyboardHeight: 300,
    }),
  ).toBe(300);

  // Android cũ đã tự co cửa sổ -> không đệm hai lần
  expect(
    computeAndroidKeyboardOverlap({
      containerBottom: 500,
      keyboardScreenY: 500,
      keyboardHeight: 300,
    }),
  ).toBe(0);

  // Có thanh TabBar ở đáy (720 thay vì 800)
  expect(
    computeAndroidKeyboardOverlap({
      containerBottom: 720,
      keyboardScreenY: 500,
      keyboardHeight: 300,
    }),
  ).toBe(220);

  // Kẹp tối đa bằng keyboardHeight
  expect(
    computeAndroidKeyboardOverlap({
      containerBottom: 950,
      keyboardScreenY: 500,
      keyboardHeight: 300,
    }),
  ).toBe(300);
});

test('computeScrollOffsetForFocusedInput tính đúng offset cuộn ô nhập bị bàn phím che', () => {
  // Ô nằm dưới bàn phím -> cuộn xuống để đáy ô cách đỉnh bàn phím 20px
  expect(
    computeScrollOffsetForFocusedInput({
      scrollY: 100,
      viewportTop: 80,
      viewportHeight: 720,
      keyboardScreenY: 500,
      inputTop: 540,
      inputHeight: 48,
    }),
  ).toBe(208);

  // Ô đã nằm gọn trong vùng thấy được -> không cuộn
  expect(
    computeScrollOffsetForFocusedInput({
      scrollY: 0,
      viewportTop: 80,
      viewportHeight: 720,
      keyboardScreenY: 500,
      inputTop: 180,
      inputHeight: 48,
    }),
  ).toBeNull();

  // Ô bị khuất mép trên -> cuộn ngược lên
  expect(
    computeScrollOffsetForFocusedInput({
      scrollY: 120,
      viewportTop: 80,
      viewportHeight: 720,
      keyboardScreenY: 500,
      inputTop: 60,
      inputHeight: 48,
    }),
  ).toBe(80);

  // Ô cao hơn vùng thấy được -> ưu tiên đưa đầu ô về vùng thấy được
  expect(
    computeScrollOffsetForFocusedInput({
      scrollY: 50,
      viewportTop: 100,
      viewportHeight: 200,
      keyboardScreenY: 260,
      inputTop: 290,
      inputHeight: 160,
    }),
  ).toBe(220);

  // Dữ liệu không hợp lệ -> trả null
  expect(
    computeScrollOffsetForFocusedInput({
      scrollY: 0,
      viewportTop: 0,
      viewportHeight: 0,
      keyboardScreenY: 500,
      inputTop: 540,
      inputHeight: 48,
    }),
  ).toBeNull();
});

test('AppKeyboardAvoidingView giữ nguyên hành vi iOS khi iosPadding true/false', () => {
  mockPlatform.OS = 'ios';
  let tree!: ReactTestRenderer.ReactTestRenderer;

  act(() => {
    tree = ReactTestRenderer.create(
      <AppKeyboardAvoidingView testID="kav" style={{ flex: 1 }}>
        {null}
      </AppKeyboardAvoidingView>,
    );
  });
  expect(tree.toJSON()).toMatchObject({ type: 'KeyboardAvoidingView', props: { testID: 'kav' } });
  act(() => tree.unmount());

  act(() => {
    tree = ReactTestRenderer.create(
      <AppKeyboardAvoidingView testID="kav" iosPadding={false} style={{ flex: 1 }}>
        {null}
      </AppKeyboardAvoidingView>,
    );
  });
  expect(tree.toJSON()).toMatchObject({ type: 'View', props: { testID: 'kav' } });
  act(() => tree.unmount());
});

test('AppKeyboardAvoidingScrollView trên iOS với iosPadding=false không bọc thêm View và giữ keyboardShouldPersistTaps', () => {
  mockPlatform.OS = 'ios';
  let tree!: ReactTestRenderer.ReactTestRenderer;

  act(() => {
    tree = ReactTestRenderer.create(
      <AppKeyboardAvoidingScrollView
        iosPadding={false}
        testID="s"
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
      >
        {null}
      </AppKeyboardAvoidingScrollView>,
    );
  });
  expect(tree.toJSON()).toMatchObject({
    type: 'ScrollView',
    props: {
      testID: 's',
      keyboardShouldPersistTaps: 'handled',
    },
  });
  act(() => tree.unmount());
});

test('AppKeyboardAvoidingScrollView trên Android vừa đệm đáy vừa cuộn ô đang focus vào vùng thấy được', () => {
  const scrollTo = jest.fn();
  const focusMeasure = jest.fn((cb: (x: number, y: number, w: number, h: number) => void) =>
    cb(0, 560, 360, 48),
  );
  mockFocusedInput = {
    measureInWindow: focusMeasure,
  };

  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(
      <AppKeyboardAvoidingScrollView
        iosPadding={false}
        containerTestID="wrap"
        testID="scroll"
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1, paddingBottom: 12 }}
      >
        <KeyboardAwareTextInput testID="field" />
      </AppKeyboardAvoidingScrollView>,
      {
        createNodeMock: element => {
          if (element.type === 'View') {
            return {
              measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) =>
                cb(0, 0, 400, 800),
            };
          }
          if (element.type === 'ScrollView') {
            return {
              measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) =>
                cb(0, 80, 400, 720),
              scrollTo,
            };
          }
          return null;
        },
      },
    );
  });

  act(() => {
    emitKeyboard('keyboardDidShow', {
      endCoordinates: { screenY: 500, height: 300 },
    });
    jest.advanceTimersByTime(32);
  });

  const findHost = (testID: string) =>
    tree.root.find(node => typeof node.type === 'string' && node.props.testID === testID);

  const wrap = findHost('wrap');
  expect(wrap.props.style).toEqual(
    expect.arrayContaining([expect.objectContaining({ paddingBottom: 312 })]),
  );
  expect(scrollTo).toHaveBeenCalledWith({ y: 128, animated: true });

  // Đổi sang ô nhập khác khi bàn phím đã mở
  scrollTo.mockClear();
  focusMeasure.mockImplementation((cb: (x: number, y: number, w: number, h: number) => void) =>
    cb(0, 620, 360, 48),
  );
  act(() => {
    findHost('field').props.onFocus({});
    jest.advanceTimersByTime(32);
  });
  expect(scrollTo).toHaveBeenCalledWith({ y: 188, animated: true });

  // Ẩn bàn phím -> bỏ phần đệm
  act(() => {
    emitKeyboard('keyboardDidHide');
  });
  expect(findHost('wrap').props.style).toEqual({
    flex: 1,
    paddingBottom: 12,
  });

  act(() => tree.unmount());
});

test('AppKeyboardAvoidingScrollView bỏ qua cuộn nếu ô đang focus thuộc Modal khác (measureLayout lỗi)', () => {
  const scrollTo = jest.fn();
  mockFocusedInput = {
    measureInWindow: jest.fn((cb: (x: number, y: number, w: number, h: number) => void) =>
      cb(0, 560, 360, 48),
    ),
    measureLayout: jest.fn((_relative: unknown, _ok: () => void, fail?: () => void) => {
      fail?.();
    }),
  };

  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(
      <AppKeyboardAvoidingScrollView iosPadding={false} avoidKeyboard={false} testID="bg">
        {null}
      </AppKeyboardAvoidingScrollView>,
      {
        createNodeMock: element =>
          element.type === 'ScrollView'
            ? {
                measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) =>
                  cb(0, 80, 400, 720),
                scrollTo,
              }
            : null,
      },
    );
  });

  act(() => {
    emitKeyboard('keyboardDidShow', {
      endCoordinates: { screenY: 500, height: 300 },
    });
    jest.advanceTimersByTime(32);
  });

  expect(scrollTo).not.toHaveBeenCalled();
  act(() => tree.unmount());
});
