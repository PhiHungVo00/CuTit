import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

let mockOS: 'android' | 'ios' = 'android';
let mockScreenHeight = 840;
const mockKeyboardListeners = new Map<string, Set<(event?: unknown) => void>>();

function emitKeyboard(name: string, event?: unknown) {
  for (const listener of [...(mockKeyboardListeners.get(name) ?? [])]) {
    listener(event);
  }
}

jest.mock('react-native', () => ({
  Dimensions: {
    get: (dim: string) =>
      dim === 'screen' ? { width: 390, height: mockScreenHeight } : { width: 390, height: mockScreenHeight },
  },
  Keyboard: {
    addListener: (name: string, cb: (event?: unknown) => void) => {
      if (!mockKeyboardListeners.has(name)) mockKeyboardListeners.set(name, new Set());
      mockKeyboardListeners.get(name)!.add(cb);
      return {
        remove: () => {
          mockKeyboardListeners.get(name)?.delete(cb);
        },
      };
    },
  },
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Platform: {
    get OS() {
      return mockOS;
    },
  },
  StyleSheet: {
    create: (styles: object) => styles,
    flatten: (style: unknown) =>
      Array.isArray(style)
        ? Object.assign({}, ...style.filter(Boolean))
        : (style ?? undefined),
  },
  View: 'View',
}));

const {
  AppKeyboardAvoidingView,
  computeAndroidKeyboardOverlap,
} = require('../src/ui/AppKeyboardAvoidingView') as typeof import('../src/ui/AppKeyboardAvoidingView');

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let renderer: ReactTestRenderer | undefined;
let consoleError: jest.SpyInstance;
let mockRect = { y: 0, height: 816 };

const flatStyle = (style: unknown): Record<string, unknown> =>
  Array.isArray(style)
    ? Object.assign({}, ...style.filter(Boolean))
    : ((style as Record<string, unknown>) ?? {});

const mountBox = async (props: Partial<React.ComponentProps<typeof AppKeyboardAvoidingView>> = {}) => {
  await act(async () => {
    renderer = create(
      <AppKeyboardAvoidingView testID="box" style={{ flex: 1 }} {...props}>
        <React.Fragment />
      </AppKeyboardAvoidingView>,
      {
        createNodeMock: element =>
          (element.props as { testID?: string }).testID === 'box'
            ? {
                measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => {
                  cb(0, mockRect.y, 390, mockRect.height);
                },
              }
            : null,
      },
    );
  });
};

const findHostBox = () =>
  renderer!.root.find(node => String(node.type) === 'View' && node.props.testID === 'box');

beforeEach(() => {
  mockOS = 'android';
  mockScreenHeight = 840;
  mockRect = { y: 0, height: 816 };
  mockKeyboardListeners.clear();
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  const log = console.error;
  consoleError = jest.spyOn(console, 'error').mockImplementation((message, ...args) => {
    if (!String(message).includes('react-test-renderer is deprecated')) log(message, ...args);
  });
});

afterEach(async () => {
  await act(async () => {
    renderer?.unmount();
  });
  renderer = undefined;
  consoleError.mockRestore();
  delete actEnvironment.IS_REACT_ACT_ENVIRONMENT;
});

describe('computeAndroidKeyboardOverlap', () => {
  test('computes full overlap when Android 15 edge-to-edge does not resize window', () => {
    expect(
      computeAndroidKeyboardOverlap({
        containerBottom: 840,
        keyboardScreenY: 540,
        keyboardHeight: 300,
      }),
    ).toBe(300);
  });

  test('subtracts bottom safe-area inset already applied above screen bottom', () => {
    expect(
      computeAndroidKeyboardOverlap({
        containerBottom: 816,
        keyboardScreenY: 540,
        keyboardHeight: 300,
      }),
    ).toBe(276);
  });

  test('subtracts TabBar height sitting below the container', () => {
    expect(
      computeAndroidKeyboardOverlap({
        containerBottom: 756,
        keyboardScreenY: 540,
        keyboardHeight: 300,
      }),
    ).toBe(216);
  });

  test('returns 0 when older Android adjustResize already shrunk the container', () => {
    expect(
      computeAndroidKeyboardOverlap({
        containerBottom: 540,
        keyboardScreenY: 540,
        keyboardHeight: 300,
      }),
    ).toBe(0);
    expect(
      computeAndroidKeyboardOverlap({
        containerBottom: 480,
        keyboardScreenY: 540,
        keyboardHeight: 300,
      }),
    ).toBe(0);
  });

  test('clamps overlap to [0, keyboardHeight] and guards invalid values', () => {
    expect(
      computeAndroidKeyboardOverlap({
        containerBottom: 900,
        keyboardScreenY: 540,
        keyboardHeight: 300,
      }),
    ).toBe(300);
    expect(
      computeAndroidKeyboardOverlap({
        containerBottom: Number.NaN,
        keyboardScreenY: 540,
        keyboardHeight: 300,
      }),
    ).toBe(0);
    expect(
      computeAndroidKeyboardOverlap({
        containerBottom: 840,
        keyboardScreenY: 540,
        keyboardHeight: 0,
      }),
    ).toBe(0);
  });
});

describe('AppKeyboardAvoidingView', () => {
  test('applies measured overlap on Android edge-to-edge and resets on keyboard hide', async () => {
    mockRect = { y: 0, height: 816 };
    await mountBox();

    expect(flatStyle(findHostBox().props.style).paddingBottom).toBeUndefined();

    await act(async () => {
      emitKeyboard('keyboardDidShow', { endCoordinates: { screenX: 0, screenY: 540, width: 390, height: 300 } });
    });
    expect(flatStyle(findHostBox().props.style).paddingBottom).toBe(276);

    await act(async () => {
      emitKeyboard('keyboardDidHide');
    });
    expect(flatStyle(findHostBox().props.style).paddingBottom).toBeUndefined();
  });

  test('subtracts bottom TabBar height automatically on Android', async () => {
    mockRect = { y: 0, height: 756 };
    await mountBox();

    await act(async () => {
      emitKeyboard('keyboardDidShow', { endCoordinates: { screenX: 0, screenY: 540, width: 390, height: 300 } });
    });
    expect(flatStyle(findHostBox().props.style).paddingBottom).toBe(216);
  });

  test('avoids double padding when adjustResize shrinks window after keyboardDidShow', async () => {
    mockRect = { y: 0, height: 840 };
    await mountBox();

    await act(async () => {
      emitKeyboard('keyboardDidShow', { endCoordinates: { screenX: 0, screenY: 540, width: 390, height: 300 } });
    });
    expect(flatStyle(findHostBox().props.style).paddingBottom).toBe(300);

    mockRect = { y: 0, height: 540 };
    await act(async () => {
      findHostBox().props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 540 } } });
    });
    expect(flatStyle(findHostBox().props.style).paddingBottom).toBeUndefined();
  });

  test('preserves base paddingBottom on caller style when keyboard overlaps', async () => {
    mockRect = { y: 0, height: 816 };
    await mountBox({ style: { flex: 1, paddingBottom: 22 } });

    await act(async () => {
      emitKeyboard('keyboardDidShow', { endCoordinates: { screenX: 0, screenY: 540, width: 390, height: 300 } });
    });
    expect(flatStyle(findHostBox().props.style).paddingBottom).toBe(298);
  });

  test('falls back to screen height when endCoordinates.screenY is missing', async () => {
    mockScreenHeight = 840;
    mockRect = { y: 0, height: 800 };
    await mountBox();

    await act(async () => {
      emitKeyboard('keyboardDidShow', { endCoordinates: { screenX: 0, screenY: 0, width: 390, height: 300 } });
    });
    expect(flatStyle(findHostBox().props.style).paddingBottom).toBe(260);
  });

  test('keeps KeyboardAvoidingView behavior="padding" on iOS unless iosPadding is false', async () => {
    mockOS = 'ios';
    await mountBox();
    const kav = renderer!.root.findByType('KeyboardAvoidingView' as never);
    expect(kav.props.behavior).toBe('padding');

    await act(async () => {
      renderer?.unmount();
    });
    await mountBox({ iosPadding: false });
    expect(renderer!.root.findAllByType('KeyboardAvoidingView' as never)).toHaveLength(0);
    expect(findHostBox()).toBeTruthy();
  });
});
