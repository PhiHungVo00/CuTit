import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { isAudioBusy } from '@vietlearning/shared/audio/focus';

type PositionInfo = {
  positionMs: number;
  durationMs: number;
  state: 'idle' | 'preparing' | 'playing' | 'paused';
};

const mockAttachmentUrl = jest.fn<
  Promise<{ url: string; expiresAt?: string }>,
  [string, AbortSignal]
>();

let nativePos: PositionInfo | null = null;
const mockNativeFull = {
  stop: jest.fn<Promise<void>, []>(async () => undefined),
  play: jest.fn<Promise<void>, [string, number]>(() => new Promise<void>(() => undefined)),
  speak: jest.fn<Promise<void>, [string, number]>(async () => undefined),
  pause: jest.fn<Promise<boolean>, []>(async () => true),
  resume: jest.fn<Promise<boolean>, []>(async () => true),
  seek: jest.fn<Promise<number | null>, [number]>(async ms => ms),
  getPosition: jest.fn<Promise<PositionInfo | null>, []>(async () => nativePos),
};
const mockNativeLegacy = {
  stop: jest.fn<Promise<void>, []>(async () => undefined),
  play: jest.fn<Promise<void>, [string, number]>(() => new Promise<void>(() => undefined)),
  speak: jest.fn<Promise<void>, [string, number]>(async () => undefined),
};
let mockActiveNative: typeof mockNativeFull | typeof mockNativeLegacy = mockNativeFull;

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}));

jest.mock('@vietlearning/api-client', () => ({
  GatewayRequestError: class GatewayRequestError extends Error {},
  gatewayBaseUrl: () => 'https://gw.test',
  request: jest.fn(),
}));

jest.mock('../src/content/source', () => ({ getContentVersion: () => 0 }));
jest.mock('../src/auth/session', () => ({
  session: {
    info: async () => null,
    getToken: async () => null,
    getUserToken: async () => '',
  },
}));

jest.mock('../src/i18n/social', () => ({
  socialFullMessages: { useT: () => (key: string) => key },
}));

jest.mock('../src/more/DetailParts', () => ({
  DetailButton: 'DetailButton',
  DetailText: 'DetailText',
}));

jest.mock('../src/friends/SocialRoutes', () => ({
  social: {
    attachmentUrl: (id: string, signal: AbortSignal) => mockAttachmentUrl(id, signal),
  },
}));

jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  Image: 'Image',
  Modal: 'Modal',
  NativeModules: {
    CuTitSecureStorage: { gatewayUrl: 'https://gw.test', debugBuild: false },
    get CuTitPlayback() {
      return mockActiveNative;
    },
  },
  Platform: { OS: 'android' },
  Pressable: 'Pressable',
  StyleSheet: { create: <T extends object>(styles: T): T => styles },
  Text: 'Text',
  View: 'View',
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 10, right: 0, bottom: 20, left: 0 }),
}));

const { ChatAttachment } = require('../src/friends/ChatAttachment') as typeof import('../src/friends/ChatAttachment');

const actEnv = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let renderer: ReactTestRenderer | undefined;
let consoleError: jest.SpyInstance;

async function flushMicrotasks(rounds = 6) {
  await act(async () => {
    for (let i = 0; i < rounds; i++) {
      await Promise.resolve();
    }
  });
}

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    for (let i = 0; i < 4; i++) {
      await Promise.resolve();
    }
  });
}

function makeDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function allText(): string {
  return renderer!.root
    .findAll(node => String(node.type) === 'Text' || String(node.type) === 'DetailText')
    .map(node => node.props.children)
    .flat()
    .join(' ');
}

const toggleBtn = () => renderer!.root.findByProps({ testID: 'voice-bubble-toggle' });
const waveform = () => renderer!.root.findByProps({ testID: 'voice-bubble-waveform' });
const durationLabel = () => renderer!.root.findByProps({ testID: 'voice-bubble-duration' });

async function mountVoice(durationMs = 12_000, waveformData?: number[]) {
  await act(async () => {
    renderer = create(
      <ChatAttachment
        attachment={{
          id: 'att-1',
          media: 'voice',
          durationMs,
          waveform: waveformData ?? [40, 120, 200, 80],
        }}
      />,
    );
  });
  await flushMicrotasks();
}

async function mountImage(width = 640, height = 480) {
  await act(async () => {
    renderer = create(
      <ChatAttachment
        attachment={{
          id: 'img-1',
          media: 'image',
          width,
          height,
        }}
      />,
    );
  });
  await flushMicrotasks();
}

const thumbImage = () =>
  renderer!.root
    .findByProps({ testID: 'attachment-image-press' })
    .findByType('Image' as never);

beforeEach(() => {
  jest.useFakeTimers();
  actEnv.IS_REACT_ACT_ENVIRONMENT = true;
  const originalError = console.error;
  consoleError = jest.spyOn(console, 'error').mockImplementation((message, ...args) => {
    if (!String(message).includes('react-test-renderer is deprecated')) {
      originalError(message, ...args);
    }
  });
  mockActiveNative = mockNativeFull;
  nativePos = { positionMs: 0, durationMs: 12_000, state: 'playing' };
  mockAttachmentUrl.mockReset().mockResolvedValue({
    url: 'https://cdn.test/voice-1.m4a',
  });
  mockNativeFull.stop.mockReset().mockResolvedValue(undefined);
  mockNativeFull.play.mockReset().mockImplementation(() => new Promise<void>(() => undefined));
  mockNativeFull.speak.mockReset().mockResolvedValue(undefined);
  mockNativeFull.pause.mockReset().mockResolvedValue(true);
  mockNativeFull.resume.mockReset().mockResolvedValue(true);
  mockNativeFull.seek.mockReset().mockImplementation(async ms => ms);
  mockNativeFull.getPosition.mockReset().mockImplementation(async () => nativePos);
  mockNativeLegacy.stop.mockReset().mockResolvedValue(undefined);
  mockNativeLegacy.play.mockReset().mockImplementation(() => new Promise<void>(() => undefined));
  mockNativeLegacy.speak.mockReset().mockResolvedValue(undefined);
});

afterEach(async () => {
  if (renderer) {
    await act(async () => {
      renderer?.unmount();
    });
    renderer = undefined;
  }
  consoleError.mockRestore();
  delete actEnv.IS_REACT_ACT_ENVIRONMENT;
  jest.useRealTimers();
});

test('plays, polls native position, pauses with audio focus released, and resumes from paused position', async () => {
  const playback = makeDeferred<void>();
  mockNativeFull.play.mockReturnValueOnce(playback.promise);
  await mountVoice(12_000);

  expect(durationLabel().props.children).toBe('0:12');
  expect(toggleBtn().props.accessibilityLabel).toBe('media.play');
  expect(waveform().props.accessibilityRole).toBe('adjustable');
  expect(waveform().props.accessibilityActions).toEqual([
    { name: 'increment' },
    { name: 'decrement' },
  ]);

  await act(async () => {
    toggleBtn().props.onPress();
  });
  expect(mockNativeFull.play).toHaveBeenCalledWith('https://cdn.test/voice-1.m4a', 1);
  expect(toggleBtn().props.accessibilityLabel).toBe('media.pause');
  expect(isAudioBusy()).toBe(true);

  nativePos = { positionMs: 4_300, durationMs: 12_000, state: 'playing' };
  await advance(200);
  expect(durationLabel().props.children).toBe('0:04');
  expect(waveform().props.accessibilityValue).toEqual({
    min: 0,
    max: 12,
    now: 4,
    text: '0:04 / 0:12',
  });

  // Pause keeps native player alive and updates to final native position.
  nativePos = { positionMs: 5_100, durationMs: 12_000, state: 'paused' };
  await act(async () => {
    toggleBtn().props.onPress();
  });
  await flushMicrotasks();
  expect(mockNativeFull.pause).toHaveBeenCalledTimes(1);
  expect(mockNativeFull.stop).toHaveBeenCalledTimes(1); // only the initial stop inside playRemoteAudio
  expect(durationLabel().props.children).toBe('0:05');
  expect(toggleBtn().props.accessibilityLabel).toBe('media.play');
  expect(isAudioBusy()).toBe(false);

  // Polling must stop while paused.
  const pollsWhenPaused = mockNativeFull.getPosition.mock.calls.length;
  await advance(600);
  expect(mockNativeFull.getPosition).toHaveBeenCalledTimes(pollsWhenPaused);

  // Resume continues on the same native player without calling play() again.
  await act(async () => {
    toggleBtn().props.onPress();
  });
  await flushMicrotasks();
  expect(mockNativeFull.resume).toHaveBeenCalledTimes(1);
  expect(mockNativeFull.play).toHaveBeenCalledTimes(1);
  expect(isAudioBusy()).toBe(true);
  expect(toggleBtn().props.accessibilityLabel).toBe('media.pause');

  // Natural completion resets position back to 0 and shows full duration.
  await act(async () => {
    playback.resolve();
  });
  await flushMicrotasks();
  expect(toggleBtn().props.accessibilityLabel).toBe('media.play');
  expect(durationLabel().props.children).toBe('0:12');
  expect(isAudioBusy()).toBe(false);
});

test('handles interruption quietly without showing error and keeps position for next play', async () => {
  const playback = makeDeferred<void>();
  mockNativeFull.play.mockReturnValueOnce(playback.promise);
  await mountVoice(12_000);

  await act(async () => {
    toggleBtn().props.onPress();
  });
  nativePos = { positionMs: 6_200, durationMs: 12_000, state: 'playing' };
  await advance(200);
  expect(durationLabel().props.children).toBe('0:06');

  await act(async () => {
    playback.reject(new Error('interrupted'));
  });
  await flushMicrotasks();
  expect(toggleBtn().props.accessibilityLabel).toBe('media.play');
  expect(durationLabel().props.children).toBe('0:06');
  expect(allText()).not.toContain('media.loadFail');
  expect(isAudioBusy()).toBe(false);
});

test('shows loadFail and resets position on real playback error', async () => {
  const playback = makeDeferred<void>();
  mockNativeFull.play.mockReturnValueOnce(playback.promise);
  await mountVoice(12_000);

  await act(async () => {
    toggleBtn().props.onPress();
  });
  nativePos = { positionMs: 3_000, durationMs: 12_000, state: 'playing' };
  await advance(200);

  await act(async () => {
    playback.reject(new Error('cannot-play'));
  });
  await flushMicrotasks();
  expect(allText()).toContain('media.loadFail');
  expect(durationLabel().props.children).toBe('0:12');
  expect(isAudioBusy()).toBe(false);
});

test('seeks on waveform touch drag without letting polling override scrubbing, and commits on release', async () => {
  await mountVoice(12_000);
  await act(async () => {
    toggleBtn().props.onPress();
  });

  await act(async () => {
    waveform().props.onLayout({ nativeEvent: { layout: { width: 100 } } });
    waveform().props.onResponderGrant({ nativeEvent: { locationX: 50 } });
  });
  expect(durationLabel().props.children).toBe('0:06');
  expect(mockNativeFull.seek).not.toHaveBeenCalled();

  // Polling during drag must not overwrite scrubbed preview.
  nativePos = { positionMs: 1_000, durationMs: 12_000, state: 'playing' };
  await advance(300);
  expect(durationLabel().props.children).toBe('0:06');

  await act(async () => {
    waveform().props.onResponderMove({ nativeEvent: { locationX: 75 } });
  });
  expect(durationLabel().props.children).toBe('0:09');

  await act(async () => {
    waveform().props.onResponderRelease({ nativeEvent: { locationX: 75 } });
  });
  expect(mockNativeFull.seek).toHaveBeenCalledWith(9_000);
});

test('seeks before first play and passes startAtMs straight to native play + seek', async () => {
  await mountVoice(12_000);
  await act(async () => {
    waveform().props.onLayout({ nativeEvent: { layout: { width: 100 } } });
    waveform().props.onResponderRelease({ nativeEvent: { locationX: 50 } });
  });
  expect(mockNativeFull.seek).not.toHaveBeenCalled();
  expect(durationLabel().props.children).toBe('0:06');

  await act(async () => {
    toggleBtn().props.onPress();
  });
  expect(mockNativeFull.play).toHaveBeenCalledWith('https://cdn.test/voice-1.m4a', 1);
  expect(mockNativeFull.seek).toHaveBeenCalledWith(6_000);
});

test('supports TalkBack increment and decrement accessibility actions with clamping', async () => {
  await mountVoice(12_000);
  await act(async () => {
    toggleBtn().props.onPress();
  });

  await act(async () => {
    waveform().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
  });
  expect(mockNativeFull.seek).toHaveBeenLastCalledWith(5_000);
  expect(waveform().props.accessibilityValue.now).toBe(5);

  await act(async () => {
    waveform().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
  });
  expect(mockNativeFull.seek).toHaveBeenLastCalledWith(10_000);

  await act(async () => {
    waveform().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
  });
  expect(mockNativeFull.seek).toHaveBeenLastCalledWith(12_000);

  await act(async () => {
    waveform().props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } });
  });
  expect(mockNativeFull.seek).toHaveBeenLastCalledWith(7_000);
});

test('uses 1 second TalkBack step for short clips under 10 seconds', async () => {
  await mountVoice(4_000);
  await act(async () => {
    toggleBtn().props.onPress();
  });
  await act(async () => {
    waveform().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
  });
  expect(mockNativeFull.seek).toHaveBeenLastCalledWith(1_000);
});

test('defers refreshed signed URL while playing, swaps on pause, and seeks back on next play', async () => {
  const firstExpiry = new Date(Date.now() + 25_000).toISOString();
  mockAttachmentUrl
    .mockResolvedValueOnce({ url: 'https://cdn.test/voice-old.m4a', expiresAt: firstExpiry })
    .mockResolvedValueOnce({ url: 'https://cdn.test/voice-new.m4a' });

  await mountVoice(12_000);
  await act(async () => {
    toggleBtn().props.onPress();
  });
  nativePos = { positionMs: 5_400, durationMs: 12_000, state: 'playing' };
  await advance(200);
  expect(durationLabel().props.children).toBe('0:05');

  // Signed URL refreshes while still playing: must NOT interrupt current playback.
  await advance(5_000);
  expect(mockAttachmentUrl).toHaveBeenCalledTimes(2);
  expect(mockNativeFull.play).toHaveBeenCalledTimes(1);
  expect(mockNativeFull.stop).toHaveBeenCalledTimes(1);

  // Pausing swaps in the refreshed URL and releases the old native player while preserving pos.
  await act(async () => {
    toggleBtn().props.onPress();
  });
  expect(mockNativeFull.stop).toHaveBeenCalledTimes(2);
  expect(durationLabel().props.children).toBe('0:05');

  // Pressing play again loads the refreshed URL and seeks straight back to 5.4s.
  await act(async () => {
    toggleBtn().props.onPress();
  });
  expect(mockNativeFull.play).toHaveBeenLastCalledWith('https://cdn.test/voice-new.m4a', 1);
  expect(mockNativeFull.seek).toHaveBeenLastCalledWith(5_400);
});

test('falls back safely when native module lacks pause/resume/seek/getPosition', async () => {
  mockActiveNative = mockNativeLegacy;
  await mountVoice(12_000);
  expect(waveform().props.accessible).toBe(false);

  await act(async () => {
    toggleBtn().props.onPress();
  });
  expect(mockNativeLegacy.play).toHaveBeenCalledWith('https://cdn.test/voice-1.m4a', 1);

  await act(async () => {
    toggleBtn().props.onPress();
  });
  expect(mockNativeLegacy.stop).toHaveBeenCalledTimes(2);
  expect(durationLabel().props.children).toBe('0:12');
  expect(isAudioBusy()).toBe(false);
});

test('stops native player when unmounting while paused', async () => {
  await mountVoice(12_000);
  await act(async () => {
    toggleBtn().props.onPress();
  });
  await act(async () => {
    toggleBtn().props.onPress();
  });
  await flushMicrotasks();
  expect(mockNativeFull.stop).toHaveBeenCalledTimes(1);

  await act(async () => {
    renderer!.unmount();
  });
  renderer = undefined;
  expect(mockNativeFull.stop).toHaveBeenCalledTimes(2);
});

test('does not let a late pause resolve release audio focus after a quick resume', async () => {
  const pauseDeferred = makeDeferred<boolean>();
  mockNativeFull.pause.mockReturnValueOnce(pauseDeferred.promise);
  await mountVoice(12_000);

  await act(async () => {
    toggleBtn().props.onPress(); // play
  });
  expect(isAudioBusy()).toBe(true);

  await act(async () => {
    toggleBtn().props.onPress(); // pause (in-flight)
  });
  await act(async () => {
    toggleBtn().props.onPress(); // quick resume before pause resolves
  });
  expect(isAudioBusy()).toBe(true);

  await act(async () => {
    pauseDeferred.resolve(true);
  });
  await flushMicrotasks();
  expect(isAudioBusy()).toBe(true);
});

test('tapping an image opens a full-screen Modal viewer and closes via button, backdrop, and Android Back', async () => {
  mockAttachmentUrl.mockResolvedValueOnce({ url: 'https://cdn.test/img-1.jpg' });
  await mountImage();

  expect(renderer!.root.findAllByType('Modal' as never)).toHaveLength(0);
  const openBtn = renderer!.root.findByProps({ testID: 'attachment-image-press' });
  expect(openBtn.props.accessibilityRole).toBe('button');
  expect(openBtn.props.accessibilityLabel).toBe('media.imageAlt');

  await act(async () => {
    openBtn.props.onPress();
  });

  const modal = renderer!.root.findByType('Modal' as never);
  expect(modal.props.transparent).toBe(true);
  expect(modal.props.visible).toBe(true);
  expect(modal.props.statusBarTranslucent).toBe(true);
  expect(modal.props.navigationBarTranslucent).toBe(true);

  const overlay = renderer!.root.findByProps({ testID: 'image-viewer-modal' });
  expect(overlay.props.accessibilityViewIsModal).toBe(true);
  const overlayStyle = Object.assign({}, ...overlay.props.style.filter(Boolean));
  expect(overlayStyle.backgroundColor).toBe('rgba(0, 0, 0, 0.92)');
  expect(overlayStyle.paddingTop).toBe(74);
  expect(overlayStyle.paddingBottom).toBe(44);

  const fullImage = renderer!.root.findByProps({ testID: 'image-viewer-image' });
  expect(fullImage.props.resizeMode).toBe('contain');
  expect(fullImage.props.source).toEqual({ uri: 'https://cdn.test/img-1.jpg' });

  const closeBtn = renderer!.root.findByProps({ testID: 'image-viewer-close' });
  expect(closeBtn.props.accessibilityRole).toBe('button');
  expect(closeBtn.props.accessibilityLabel).toBe('media.close');
  const closeStyle = Object.assign({}, ...closeBtn.props.style({ pressed: false }).filter(Boolean));
  expect(closeStyle.width).toBeGreaterThanOrEqual(44);
  expect(closeStyle.height).toBeGreaterThanOrEqual(44);
  expect(closeStyle.top).toBe(22);
  expect(closeStyle.right).toBe(12);

  // Close via close button
  await act(async () => {
    closeBtn.props.onPress();
  });
  expect(renderer!.root.findAllByType('Modal' as never)).toHaveLength(0);

  // Close via backdrop tap
  await act(async () => {
    openBtn.props.onPress();
  });
  await act(async () => {
    renderer!.root.findByProps({ testID: 'image-viewer-backdrop' }).props.onPress();
  });
  expect(renderer!.root.findAllByType('Modal' as never)).toHaveLength(0);

  // Close via Android hardware Back
  await act(async () => {
    openBtn.props.onPress();
  });
  await act(async () => {
    renderer!.root.findByType('Modal' as never).props.onRequestClose();
  });
  expect(renderer!.root.findAllByType('Modal' as never)).toHaveLength(0);
});

test('image viewer reflects refreshed signed URL and closes when retry fails', async () => {
  const firstExpiry = new Date(Date.now() + 25_000).toISOString();
  mockAttachmentUrl
    .mockResolvedValueOnce({ url: 'https://cdn.test/img-old.jpg', expiresAt: firstExpiry })
    .mockResolvedValueOnce({ url: 'https://cdn.test/img-new.jpg' })
    .mockResolvedValueOnce({ url: 'https://cdn.test/img-retry.jpg' });

  await mountImage();
  await act(async () => {
    renderer!.root.findByProps({ testID: 'attachment-image-press' }).props.onPress();
  });
  expect(renderer!.root.findByProps({ testID: 'image-viewer-image' }).props.source).toEqual({
    uri: 'https://cdn.test/img-old.jpg',
  });

  // Signed URL refreshes while viewer is open
  await advance(5_000);
  expect(mockAttachmentUrl).toHaveBeenCalledTimes(2);
  expect(renderer!.root.findByProps({ testID: 'image-viewer-image' }).props.source).toEqual({
    uri: 'https://cdn.test/img-new.jpg',
  });

  // First load error retries once; second error closes viewer and shows retry UI
  await act(async () => {
    thumbImage().props.onError();
  });
  await flushMicrotasks();
  expect(mockAttachmentUrl).toHaveBeenCalledTimes(3);
  expect(renderer!.root.findAllByType('Modal' as never)).toHaveLength(1);

  await act(async () => {
    thumbImage().props.onError();
  });
  await flushMicrotasks();
  expect(renderer!.root.findAllByType('Modal' as never)).toHaveLength(0);
  expect(allText()).toContain('media.loadFail');
  expect(renderer!.root.findByType('DetailButton' as never).props.label).toBe('retry');
});

test('wraps image and voice bubbles in distinct mine vs peer colors and tail corners', async () => {
  const flatStyle = (style: unknown) =>
    Object.assign({}, ...(Array.isArray(style) ? style : [style]).filter(Boolean));

  mockAttachmentUrl.mockResolvedValue({ url: 'https://cdn.test/img-1.jpg' });
  await act(async () => {
    renderer = create(<ChatAttachment attachment={{ id: 'i1', media: 'image', width: 200, height: 120 }} mine={false} />);
  });
  await flushMicrotasks();
  const peerImg = flatStyle(renderer!.root.findByProps({ testID: 'attachment-image-bubble' }).props.style);
  expect(peerImg.backgroundColor).toBe('#e3eff5');
  expect(peerImg.borderBottomLeftRadius).toBe(5);

  await act(async () => {
    renderer!.update(<ChatAttachment attachment={{ id: 'i2', media: 'image', width: 200, height: 120 }} mine />);
  });
  await flushMicrotasks();
  const myImg = flatStyle(renderer!.root.findByProps({ testID: 'attachment-image-bubble' }).props.style);
  expect(myImg.backgroundColor).toBe('#e6efe0');
  expect(myImg.borderBottomRightRadius).toBe(5);

  await act(async () => {
    renderer!.update(<ChatAttachment attachment={{ id: 'v1', media: 'voice', durationMs: 4000 }} mine={false} />);
  });
  await flushMicrotasks();
  const peerVoice = flatStyle(renderer!.root.findByProps({ testID: 'voice-bubble-container' }).props.style);
  expect(peerVoice.backgroundColor).toBe('#e3eff5');
  expect(peerVoice.borderBottomLeftRadius).toBe(5);

  await act(async () => {
    renderer!.update(<ChatAttachment attachment={{ id: 'v2', media: 'voice', durationMs: 4000 }} mine />);
  });
  await flushMicrotasks();
  const myVoice = flatStyle(renderer!.root.findByProps({ testID: 'voice-bubble-container' }).props.style);
  expect(myVoice.backgroundColor).toBe('#e6efe0');
  expect(myVoice.borderBottomRightRadius).toBe(5);
});
