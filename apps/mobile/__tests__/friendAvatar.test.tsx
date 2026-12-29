import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AVATAR_MAX_BYTES } from '@vietlearning/contracts/api/avatar';

const owner = { userId: '00000000-0000-4000-8000-000000000001', kind: 'account' as const };
const nextOwner = { userId: '00000000-0000-4000-8000-000000000002', kind: 'account' as const };
const pairId = '00000000-0000-4000-8000-000000000003';
const otherPair = '00000000-0000-4000-8000-000000000004';
const mockInfo = jest.fn();
const mockGetToken = jest.fn(async (..._args: unknown[]) => 'test-token');
const mockBlocked = jest.fn(() => null as string | null);
const mockSend = jest.fn();
const mockClose = jest.fn();
const mockUserListeners = new Set<() => void>();
const mockLockListeners = new Set<() => void>();
const mockAppListeners = new Set<(state: string) => void>();
const mockAppState = { currentState: 'active', addEventListener: (_event: string, cb: (state: string) => void) => {
  mockAppListeners.add(cb);
  return { remove: () => mockAppListeners.delete(cb) };
} };

jest.mock('react-native', () => ({
  AppState: { get currentState() { return mockAppState.currentState; },
    addEventListener: (event: string, cb: (state: string) => void) => mockAppState.addEventListener(event, cb) },
  Image: 'Image', Text: 'Text', View: 'View',
  StyleSheet: { create: (styles: object) => styles },
}));
jest.mock('@vietlearning/api-client', () => ({ send: (...args: unknown[]) => mockSend(...args) }));
jest.mock('../src/auth/session', () => ({
  session: {
    info: () => mockInfo(), getUserToken: (...args: unknown[]) => mockGetToken(...args),
    blockedReason: () => mockBlocked(),
    onUserChange: (cb: () => void) => { mockUserListeners.add(cb); return () => mockUserListeners.delete(cb); },
  },
  onAccountLocked: (cb: () => void) => { mockLockListeners.add(cb); return () => mockLockListeners.delete(cb); },
}));

import { FriendAvatar, createFriendAvatarScheduler, friendAvatarPath, loadFriendAvatar } from '../src/friends/FriendAvatar';

// Một WebP public của app, không dùng ảnh/tài khoản cá nhân.
const bytes = readFileSync(join(__dirname, '../src/assets/cutit/cutit-chao.webp'));
const base64 = bytes.toString('base64');
const expected = 'data:image/webp;base64,' + base64;
const response = (mime = 'image/webp', size = bytes.length) => ({
  status: 200, headers: { get: (name: string) => name === 'content-type' ? mime : null },
  blob: async () => ({ size, type: mime, data: base64, close: mockClose }),
});

const previousReader = globalThis.FileReader;
class Reader {
  result: string | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  readAsDataURL(blob: Blob & { data: string }) {
    this.result = `data:${blob.type};base64,${blob.data}`;
    this.onload?.();
  }
  abort() { this.onabort?.(); }
}
let tree: ReactTestRenderer | undefined;
const flush = async (rounds = 100) => {
  await act(async () => { for (let i = 0; i < rounds; i++) await Promise.resolve(); });
};
function image() { return tree!.root.findAllByType('Image' as never)[0]; }
function initial() { return tree!.root.findByProps({ testID: 'friend-avatar-initial' }); }
async function mount(props: React.ComponentProps<typeof FriendAvatar>) {
  act(() => { tree = create(<FriendAvatar {...props} />); });
  await flush();
}
function appState(state: string) {
  mockAppState.currentState = state;
  act(() => { mockAppListeners.forEach(cb => cb(state)); });
}

beforeEach(() => {
  jest.useFakeTimers();
  globalThis.FileReader = Reader as unknown as typeof FileReader;
  mockInfo.mockReset().mockResolvedValue(owner);
  mockGetToken.mockClear();
  mockClose.mockClear();
  mockBlocked.mockReset().mockReturnValue(null);
  mockSend.mockReset().mockResolvedValue(response());
  mockAppState.currentState = 'active';
});
afterEach(() => {
  if (tree) act(() => tree!.unmount());
  tree = undefined;
  expect(mockAppListeners.size).toBe(0);
  expect(mockUserListeners.size).toBe(0);
  expect(mockLockListeners.size).toBe(0);
  globalThis.FileReader = previousReader;
  jest.useRealTimers();
});

test('only authorized pair endpoints; retry cannot change the owner, no cache', async () => {
  expect(friendAvatarPath({ kind: 'own' })).toBe('/v1/me/avatar');
  expect(friendAvatarPath({ kind: 'friend', id: pairId })).toBe(`/v1/friends/${pairId}/avatar`);
  expect(friendAvatarPath({ kind: 'diligence', id: pairId, side: 'peer' })).toBe(`/v1/diligence/${pairId}/avatar/peer`);
  expect(friendAvatarPath({ kind: 'request', id: pairId })).toBe(`/v1/friends/requests/${pairId}/avatar`);
  expect(friendAvatarPath({ kind: 'suggestion', id: 'a'.repeat(32) })).toBe(`/v1/friends/suggestions/${'a'.repeat(32)}/avatar`);
  expect(friendAvatarPath({ kind: 'suggestion', id: '../private' })).toBeNull();
  expect(friendAvatarPath({ kind: 'friend', id: '../private' })).toBeNull();
  const signal = new AbortController().signal;
  mockSend.mockImplementationOnce(async (_path, _method, _body, _signal, _accept, _retry, options) => {
    await options.getToken('expired');
    return response();
  });
  const src = await loadFriendAvatar({ kind: 'friend', id: pairId }, signal);
  expect(src === expected).toBe(true);
  expect(mockClose).toHaveBeenCalledTimes(1);
  expect(mockGetToken).toHaveBeenCalledWith(owner, 'expired');
  expect(mockSend).toHaveBeenCalledWith(`/v1/friends/${pairId}/avatar`, 'GET', undefined, signal,
    'image/webp, image/jpeg', false, expect.objectContaining({ cache: 'no-store' }));
  await expect(loadFriendAvatar({ kind: 'friend', id: '../private' }, signal)).resolves.toBeNull();
  expect(mockSend).toHaveBeenCalledTimes(1);
});

test('missing, malformed and oversized images fail closed; a new viewer cannot inherit an old read', async () => {
  const signal = new AbortController().signal;
  const target = { kind: 'own' as const };
  mockSend.mockRejectedValueOnce({ status: 404 });
  await expect(loadFriendAvatar(target, signal)).resolves.toBeNull();
  mockSend.mockResolvedValueOnce(response('image/svg+xml'));
  await expect(loadFriendAvatar(target, signal)).resolves.toBeNull();
  mockSend.mockResolvedValueOnce(response('image/webp', AVATAR_MAX_BYTES + 1));
  await expect(loadFriendAvatar(target, signal)).resolves.toBeNull();
  mockInfo.mockResolvedValueOnce(owner).mockResolvedValueOnce(nextOwner);
  await expect(loadFriendAvatar(target, signal)).resolves.toBeNull();
  mockBlocked.mockReturnValueOnce('signed_out');
  const calls = mockSend.mock.calls.length;
  await expect(loadFriendAvatar(target, signal)).resolves.toBeNull();
  // If even the queued job's current session changed without the listener,
  // it cannot start its request under another account.
  mockInfo.mockResolvedValueOnce(nextOwner);
  await expect(loadFriendAvatar(target, signal, owner)).resolves.toBeNull();
  expect(mockSend).toHaveBeenCalledTimes(calls);
});

test('visible badge uses real image; privacy revocation, media decode loss and account lock revert to initial', async () => {
  await mount({ kind: 'friend', id: pairId, name: 'Mai' });
  expect(image()?.props.source.uri === expected).toBe(true);
  mockSend.mockRejectedValueOnce({ status: 404 });
  act(() => jest.advanceTimersByTime(15_000));
  await flush();
  expect(image()).toBeUndefined();
  expect(initial().children).toContain('M');
  act(() => jest.advanceTimersByTime(15_000));
  await flush();
  expect(image()).toBeDefined();
  act(() => image()!.props.onError());
  expect(initial().children).toContain('M');
  act(() => jest.advanceTimersByTime(15_000));
  await flush();
  expect(image()).toBeDefined();
  act(() => mockLockListeners.forEach(cb => cb()));
  expect(image()).toBeUndefined();
  const calls = mockSend.mock.calls.length;
  act(() => jest.advanceTimersByTime(30_000));
  await flush();
  expect(mockSend).toHaveBeenCalledTimes(calls);
});

test('background and session change immediately revoke; background completion cannot repaint', async () => {
  await mount({ kind: 'diligence', id: pairId, side: 'peer', name: 'Tít', size: 'rank' });
  expect(image()).toBeDefined();
  appState('background');
  expect(image()).toBeUndefined();
  const calls = mockSend.mock.calls.length;
  act(() => jest.advanceTimersByTime(30_000));
  await flush();
  expect(mockSend).toHaveBeenCalledTimes(calls);

  let finish!: (r: ReturnType<typeof response>) => void;
  mockSend.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  appState('active');
  await flush();
  expect(typeof finish).toBe('function');
  const requestSignal = mockSend.mock.calls.at(-1)![3] as AbortSignal;
  appState('background');
  expect(requestSignal.aborted).toBe(true);
  finish(response());
  await flush();
  expect(image()).toBeUndefined();

  appState('active');
  await flush();
  expect(image()).toBeDefined();
  act(() => mockUserListeners.forEach(cb => cb()));
  expect(image()).toBeUndefined();
  const afterChange = mockSend.mock.calls.length;
  appState('active');
  await flush();
  expect(mockSend).toHaveBeenCalledTimes(afterChange);
});

test('ảnh cạnh gợi ý đọc một lần: không đọc lại sau khi mời, vẫn mất khi đổi tài khoản', async () => {
  await mount({ kind: 'suggestion', id: 'a'.repeat(32), name: 'Hoa', px: 76 });
  expect(image()).toBeDefined();
  const calls = mockSend.mock.calls.length;
  act(() => jest.advanceTimersByTime(60_000));
  appState('background');
  appState('active');
  await flush();
  expect(image()).toBeDefined();
  expect(mockSend).toHaveBeenCalledTimes(calls);
  act(() => mockUserListeners.forEach(cb => cb()));
  expect(image()).toBeUndefined();
});

test('changing friendship never renders old pair image; offline/error shows initial', async () => {
  await mount({ kind: 'friend', id: pairId, name: 'Mai' });
  expect(image()).toBeDefined();
  mockSend.mockRejectedValueOnce(new Error('network'));
  act(() => tree!.update(<FriendAvatar kind="friend" id={otherPair} name="Nam" />));
  await flush();
  expect(image()).toBeUndefined();
  expect(initial().children).toContain('N');
});

test('40 mounted portraits respect 90 starts per rolling minute; no photo outlives its 15s permission', async () => {
  jest.setSystemTime(new Date('2040-01-01T00:00:00Z'));
  const roster = Array.from({ length: 40 }, (_, index) =>
    '00000000-0000-4000-8000-' + String(100 + index).padStart(12, '0'));
  act(() => { tree = create(<>{roster.map((id, index) =>
    <FriendAvatar key={id} kind="friend" id={id} name={'Learner ' + index} />)}</>); });
  await flush(1200);
  expect(mockSend).toHaveBeenCalledTimes(40);
  expect(tree!.root.findAllByType('Image' as never)).toHaveLength(40);

  act(() => jest.advanceTimersByTime(15_000));
  await flush(1200);
  expect(mockSend).toHaveBeenCalledTimes(80);
  expect(tree!.root.findAllByType('Image' as never)).toHaveLength(40);
  act(() => jest.advanceTimersByTime(15_000));
  await flush(1200);
  expect(mockSend).toHaveBeenCalledTimes(90);
  expect(tree!.root.findAllByType('Image' as never)).toHaveLength(10);
  act(() => jest.advanceTimersByTime(15_000));
  await flush(1200);
  expect(mockSend).toHaveBeenCalledTimes(90);
  expect(tree!.root.findAllByType('Image' as never)).toHaveLength(0);

  // Old queued requests keep their place rather than starving; after the
  // rolling window opens, the next visible portraits get fresh permission.
  act(() => jest.advanceTimersByTime(15_000));
  await flush(1200);
  expect(mockSend).toHaveBeenCalledTimes(130);
  expect(tree!.root.findAllByType('Image' as never)).toHaveLength(40);
  act(() => tree!.unmount());
  tree = undefined;
  act(() => jest.advanceTimersByTime(60_000));
  await flush();
  expect(mockSend).toHaveBeenCalledTimes(130);
});

test('shared scheduler bounds in-flight work and abort drops queued jobs before they start', async () => {
  const schedule = createFriendAvatarScheduler();
  const controllers = Array.from({ length: 40 }, () => new AbortController());
  let active = 0, peak = 0, started = 0;
  const pending: Array<() => void> = [];
  const jobs = controllers.map(controller => schedule('friend', controller.signal, () => {
    started++;
    active++;
    peak = Math.max(peak, active);
    return new Promise<string | null>(resolve => pending.push(() => { active--; resolve(null); }));
  }));
  await flush();
  expect(started).toBe(3);
  expect(peak).toBe(3);
  pending.shift()!();
  await flush();
  expect(started).toBe(4);
  expect(peak).toBe(3);
  controllers.slice(4).forEach(c => c.abort());
  // Finish the three existing jobs; none of the 36 cancelled jobs can start.
  pending.splice(0).forEach(resolve => resolve());
  await flush();
  await expect(Promise.all(jobs)).resolves.toEqual(Array(40).fill(null));
  expect(started).toBe(4);
  expect(active).toBe(0);
});

test('429 backs off only that route; old queued session cannot repaint or send after account change', async () => {
  jest.setSystemTime(new Date('2040-01-02T00:00:00Z'));
  mockSend.mockRejectedValueOnce({ status: 429 });
  await mount({ kind: 'friend', id: pairId, name: 'Mai' });
  expect(image()).toBeUndefined();
  expect(mockSend).toHaveBeenCalledTimes(1);
  mockSend.mockImplementation(async (_path, _method, _body, _signal, _accept, _retry, auth) => {
    await auth.getToken();
    return response();
  });
  act(() => tree!.update(<>
    <FriendAvatar key="old1" kind="friend" id={pairId} name="Mai" />
    <FriendAvatar key="old2" kind="friend" id={otherPair} name="Nam" />
    <FriendAvatar key="own" kind="own" name="Own" />
  </>));
  await flush(200);
  expect(mockSend).toHaveBeenCalledTimes(2); // independent own route is not backed off
  expect(mockSend.mock.calls[1]![0]).toBe('/v1/me/avatar');
  expect(tree!.root.findAllByType('Image' as never)).toHaveLength(1);

  mockInfo.mockResolvedValue(nextOwner);
  act(() => mockUserListeners.forEach(cb => cb()));
  expect(tree!.root.findAllByType('Image' as never)).toHaveLength(0);
  act(() => tree!.unmount());
  tree = undefined;
  const newPair = '00000000-0000-4000-8000-000000000005';
  await mount({ kind: 'friend', id: newPair, name: 'New' });
  expect(image()).toBeUndefined();
  act(() => jest.advanceTimersByTime(59_999));
  await flush();
  expect(mockSend).toHaveBeenCalledTimes(2);
  act(() => jest.advanceTimersByTime(1));
  await flush(200);
  expect(mockSend).toHaveBeenCalledTimes(3);
  expect(mockSend.mock.calls[2]![0]).toBe(`/v1/friends/${newPair}/avatar`);
  expect(mockGetToken).toHaveBeenLastCalledWith(nextOwner, undefined);
  expect(image()?.props.source.uri === expected).toBe(true);
});
