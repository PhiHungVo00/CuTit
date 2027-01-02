import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useIncomingCall } from '../src/friends/useIncomingCall';

const mockAppListeners = new Set<(state: string) => void>();
let mockAppState = 'active';
const mockUserListeners = new Set<() => void>();
let mockBlockedReason: 'signed_out' | 'merged_elsewhere' | null = null;
const mockSessionInfo = jest.fn<Promise<{ userId: string; kind: 'guest' | 'account' } | null>, []>(
  async () => ({ userId: 'account-a', kind: 'account' }),
);
const mockGetAccountToken = jest.fn(async () => 'tok');
const mockGetSocialMe = jest.fn<Promise<{ chatAvailable?: boolean; ineligible?: string | null }>, [AbortSignal?]>(
  async () => ({ chatAvailable: true, ineligible: null }),
);
const mockSockets: Array<{ connect: jest.Mock; close: jest.Mock }> = [];
const mockCreateRealtime = jest.fn(() => {
  const socket = {
    state: 'idle',
    onState: jest.fn(),
    on: jest.fn(),
    connect: jest.fn(),
    close: jest.fn(),
  };
  mockSockets.push(socket);
  return socket;
});

jest.mock('react-native', () => ({
  AppState: {
    get currentState() {
      return mockAppState;
    },
    addEventListener: (_event: string, cb: (state: string) => void) => {
      mockAppListeners.add(cb);
      return {
        remove: () => {
          mockAppListeners.delete(cb);
        },
      };
    },
  },
}));
jest.mock('@vietlearning/api-client/social', () => ({
  createRealtime: () => mockCreateRealtime(),
}));
jest.mock('@vietlearning/contracts/api/calls', () => ({
  CALL_LIMITS: { ringMs: 30000 },
}));
jest.mock('@vietlearning/shared/audio/focus', () => ({
  isAudioBusy: () => false,
}));
jest.mock('../src/audio/appAudio', () => ({
  playSfx: jest.fn(),
}));
jest.mock('../src/auth/session', () => ({
  session: {
    info: () => mockSessionInfo(),
    blockedReason: () => mockBlockedReason,
    getAccountToken: () => mockGetAccountToken(),
    onUserChange: (cb: () => void) => {
      mockUserListeners.add(cb);
      return () => {
        mockUserListeners.delete(cb);
      };
    },
  },
}));
jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => ({ sfx: false }),
}));
jest.mock('../src/update/realtime', () => ({
  appRealtimeDefaults: () => ({}),
}));
jest.mock('../src/friends/SocialRoutes', () => ({
  social: {
    getSocialMe: (signal?: AbortSignal) => mockGetSocialMe(signal),
  },
}));
jest.mock('../src/friends/useInboxRealtime', () => ({
  invalidateInboxFromRealtime: jest.fn(),
  publishRealtimeConnectionState: jest.fn(),
}));

function Harness({ enabled = true }: { enabled?: boolean }) {
  useIncomingCall(enabled);
  return null;
}

let renderer: ReactTestRenderer | undefined;

async function flushMicrotasks() {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await flushMicrotasks();
  });
}

async function emitAppState(state: string) {
  mockAppState = state;
  await act(async () => {
    mockAppListeners.forEach(cb => cb(state));
    await flushMicrotasks();
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockAppState = 'active';
  mockAppListeners.clear();
  mockUserListeners.clear();
  mockBlockedReason = null;
  mockSockets.length = 0;
  mockSessionInfo.mockResolvedValue({ userId: 'account-a', kind: 'account' });
  mockGetSocialMe.mockResolvedValue({ chatAvailable: true, ineligible: null });
});

afterEach(async () => {
  await act(async () => {
    renderer?.unmount();
    renderer = undefined;
  });
  jest.useRealTimers();
});

test('retries after a transient getSocialMe error and opens a single socket', async () => {
  mockGetSocialMe
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ chatAvailable: true, ineligible: null });

  await act(async () => {
    renderer = create(<Harness />);
    await flushMicrotasks();
  });
  expect(mockGetSocialMe).toHaveBeenCalledTimes(1);
  expect(mockCreateRealtime).not.toHaveBeenCalled();

  await advance(1999);
  expect(mockGetSocialMe).toHaveBeenCalledTimes(1);

  await advance(1);
  expect(mockGetSocialMe).toHaveBeenCalledTimes(2);
  expect(mockCreateRealtime).toHaveBeenCalledTimes(1);
  expect(mockSockets[0].connect).toHaveBeenCalledTimes(1);
});

test('retries at 2s, 5s, 15s (max 3 retries) then stops', async () => {
  mockSessionInfo.mockRejectedValue(new Error('keystore transient'));

  await act(async () => {
    renderer = create(<Harness />);
    await flushMicrotasks();
  });
  expect(mockSessionInfo).toHaveBeenCalledTimes(1);

  await advance(2000);
  expect(mockSessionInfo).toHaveBeenCalledTimes(2);

  await advance(4999);
  expect(mockSessionInfo).toHaveBeenCalledTimes(2);
  await advance(1);
  expect(mockSessionInfo).toHaveBeenCalledTimes(3);

  await advance(14999);
  expect(mockSessionInfo).toHaveBeenCalledTimes(3);
  await advance(1);
  expect(mockSessionInfo).toHaveBeenCalledTimes(4);

  await advance(60000);
  expect(mockSessionInfo).toHaveBeenCalledTimes(4);
  expect(mockCreateRealtime).not.toHaveBeenCalled();
});

test('cancels pending retry timer on unmount', async () => {
  mockGetSocialMe.mockRejectedValue(new Error('offline'));

  await act(async () => {
    renderer = create(<Harness />);
    await flushMicrotasks();
  });
  expect(mockGetSocialMe).toHaveBeenCalledTimes(1);

  await act(async () => {
    renderer!.unmount();
    renderer = undefined;
  });
  await advance(30000);
  expect(mockGetSocialMe).toHaveBeenCalledTimes(1);
});

test('cancels pending retry on account change and connects only one socket for the new account', async () => {
  mockGetSocialMe
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ chatAvailable: true, ineligible: null });

  await act(async () => {
    renderer = create(<Harness />);
    await flushMicrotasks();
  });
  expect(mockGetSocialMe).toHaveBeenCalledTimes(1);

  await act(async () => {
    mockSessionInfo.mockResolvedValue({ userId: 'account-b', kind: 'account' });
    mockUserListeners.forEach(cb => cb());
    await flushMicrotasks();
  });
  expect(mockCreateRealtime).toHaveBeenCalledTimes(1);

  await advance(30000);
  expect(mockCreateRealtime).toHaveBeenCalledTimes(1);
  expect(mockSockets).toHaveLength(1);
});

test('cancels retry in background and resets retry budget when returning to foreground', async () => {
  mockGetSocialMe.mockRejectedValue(new Error('offline'));

  await act(async () => {
    renderer = create(<Harness />);
    await flushMicrotasks();
  });
  expect(mockGetSocialMe).toHaveBeenCalledTimes(1);

  await emitAppState('background');
  await advance(30000);
  expect(mockGetSocialMe).toHaveBeenCalledTimes(1);

  mockGetSocialMe
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ chatAvailable: true, ineligible: null });
  await emitAppState('active');
  expect(mockGetSocialMe).toHaveBeenCalledTimes(2);

  await advance(2000);
  expect(mockGetSocialMe).toHaveBeenCalledTimes(3);
  expect(mockCreateRealtime).toHaveBeenCalledTimes(1);
});

test('does not create two sockets on overlapping active events', async () => {
  let resolveMe!: (value: { chatAvailable: boolean; ineligible: null }) => void;
  mockGetSocialMe.mockImplementationOnce(
    () => new Promise(resolve => { resolveMe = resolve; }),
  );

  await act(async () => {
    renderer = create(<Harness />);
    await flushMicrotasks();
  });
  await emitAppState('active');
  expect(mockGetSocialMe).toHaveBeenCalledTimes(1);

  await act(async () => {
    resolveMe({ chatAvailable: true, ineligible: null });
    await flushMicrotasks();
  });
  expect(mockCreateRealtime).toHaveBeenCalledTimes(1);

  await emitAppState('active');
  expect(mockCreateRealtime).toHaveBeenCalledTimes(1);
});

test('does not retry when session is blocked or user is a guest', async () => {
  mockBlockedReason = 'signed_out';
  await act(async () => {
    renderer = create(<Harness />);
    await flushMicrotasks();
  });
  await advance(30000);
  expect(mockSessionInfo).not.toHaveBeenCalled();

  await act(async () => {
    renderer!.unmount();
    renderer = undefined;
  });
  mockBlockedReason = null;
  mockSessionInfo.mockResolvedValue({ userId: 'guest-a', kind: 'guest' });
  await act(async () => {
    renderer = create(<Harness />);
    await flushMicrotasks();
  });
  await advance(30000);
  expect(mockSessionInfo).toHaveBeenCalledTimes(1);
  expect(mockGetSocialMe).not.toHaveBeenCalled();
});
