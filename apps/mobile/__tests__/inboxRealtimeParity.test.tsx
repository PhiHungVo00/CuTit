import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { AuthUser } from '../src/auth/session';
import type { WsServerFrame } from '@vietlearning/contracts/api/chat-social';

const A = { userId: '11111111-1111-4111-8111-111111111111', kind: 'account' } as AuthUser;
const B = { userId: '22222222-2222-4222-8222-222222222222', kind: 'account' } as AuthUser;
const C1 = '33333333-3333-4333-8333-333333333333';
const C2 = '44444444-4444-4444-8444-444444444444';
const C3 = '55555555-5555-4555-8555-555555555555';
let mockOwner: AuthUser | null = A;
let mockBlocked: string | null = null;
let mockAppState = 'active';
const mockUserListeners = new Set<() => void>();
const mockEndListeners = new Set<() => Promise<void>>();
const mockAppListeners = new Set<(state: string) => void>();
const mockRequest = jest.fn();
const mockToken = jest.fn(async (owner: Pick<AuthUser, 'kind' | 'userId'>) => owner.userId);
const mockAccountToken = jest.fn(async (owner: string, rejected?: string) => rejected ? 'renewed-token' : owner);
const mockGetSocialMe = jest.fn(async () => ({ chatAvailable: true, ineligible: null }));
type FakeSocket = ReturnType<typeof makeSocket>;
const mockSockets: FakeSocket[] = [];
type SocketOptions = NonNullable<Parameters<typeof import('@vietlearning/api-client/social').createRealtime>[0]>;
const mockFactory = jest.fn((_options: SocketOptions) => {
  const socket = makeSocket();
  mockSockets.push(socket);
  return socket;
});

function makeSocket() {
  const frames = new Set<(f: WsServerFrame) => void>();
  const states = new Set<(s: string) => void>();
  let state = 'idle';
  return {
    get state() { return state; },
    on(f: (frame: WsServerFrame) => void) { frames.add(f); return () => frames.delete(f); },
    onState(f: (s: string) => void) { states.add(f); return () => states.delete(f); },
    connect: jest.fn(),
    close: jest.fn(),
    emit(frame: WsServerFrame) { frames.forEach(fn => fn(frame)); },
    transition(next: string) { state = next; states.forEach(fn => fn(next)); },
  };
}
jest.mock('react-native', () => ({
  AppState: {
    get currentState() { return mockAppState; },
    addEventListener: (_: string, fn: (status: string) => void) => {
      mockAppListeners.add(fn); return { remove: () => mockAppListeners.delete(fn) };
    },
  },
}));
jest.mock('@vietlearning/api-client', () => ({
  GatewayRequestError: class GatewayRequestError extends Error {
    kind: string;
    constructor(kind: string, message: string) { super(message); this.kind = kind; }
  },
  request: (...args: unknown[]) => mockRequest(...args),
}));
jest.mock('@vietlearning/shared/audio/focus', () => ({ isAudioBusy: () => false }));
jest.mock('../src/audio/appAudio', () => ({ playSfx: jest.fn() }));
jest.mock('../src/more/deviceSettings', () => ({ getDeviceSettings: () => ({ sfx: true }) }));
jest.mock('@vietlearning/api-client/social', () => ({ createRealtime: (options: SocketOptions) => mockFactory(options) }));
jest.mock('../src/friends/SocialRoutes', () => ({ social: { getSocialMe: () => mockGetSocialMe() } }));
jest.mock('../src/update/realtime', () => ({ appRealtimeDefaults: () => ({}) }));
jest.mock('../src/auth/session', () => ({
  authErrorMessage: () => 'Actual load error',
  session: {
    info: async () => mockOwner,
    blockedReason: () => mockBlocked,
    getUserToken: (owner: AuthUser) => mockToken(owner),
    getAccountToken: (owner: string, rejected?: string) => mockAccountToken(owner, rejected),
    onUserChange: (fn: () => void) => { mockUserListeners.add(fn); return () => mockUserListeners.delete(fn); },
    onBeforeEnd: (fn: () => Promise<void>) => { mockEndListeners.add(fn); return () => mockEndListeners.delete(fn); },
  },
}));

import { useIncomingCall } from '../src/friends/useIncomingCall';
import { invalidateInboxFromRealtime, useInboxRealtime } from '../src/friends/useInboxRealtime';

type Req = { signal: AbortSignal; getToken(rejected?: string): Promise<string>; schema: { parse(value: unknown): unknown } };
const convo = (id: string, unread: number) => ({ id, kind: 'dm', title: null, unread, lastSeq: 10, muted: false });
let page = { conversations: [convo(C1, 0)], nextCursor: 'page-2' as string | null };
let page2 = { conversations: [convo(C1, 1), convo(C2, 0)], nextCursor: null as string | null };
let tree: ReactTestRenderer | undefined;
let inbox: ReturnType<typeof useInboxRealtime>;
let incoming: ReturnType<typeof useIncomingCall>;
function App({ showInbox = true }: { showInbox?: boolean }) {
  incoming = useIncomingCall(true);
  return showInbox ? <Inbox /> : null;
}
function Inbox() { inbox = useInboxRealtime(); return null; }

async function respond(path: string, options: Req) {
  const token = await options.getToken();
  if (options.signal.aborted || token !== mockOwner?.userId) throw Error('No active owner');
  return options.schema.parse(path.endsWith('page-2') ? page2 : page);
}
function appState(state: string) {
  mockAppState = state;
  mockAppListeners.forEach(fn => fn(state));
}
function ownerChanged(next: AuthUser | null) {
  mockOwner = next;
  mockUserListeners.forEach(fn => fn());
}
const msg = { t: 'msg' } as WsServerFrame;
const call = { t: 'call.invite', callId: C3 } as WsServerFrame;
beforeEach(() => {
  mockOwner = A; mockBlocked = null; mockAppState = 'active';
  mockSockets.length = 0;
  page = { conversations: [convo(C1, 0)], nextCursor: 'page-2' };
  page2 = { conversations: [convo(C1, 1), convo(C2, 0)], nextCursor: null };
  jest.clearAllMocks();
  mockRequest.mockImplementation(respond);
  jest.useFakeTimers();
});
afterEach(async () => {
  await act(async () => { tree?.unmount(); });
  tree = undefined;
  jest.useRealTimers();
  expect(mockUserListeners.size).toBe(0);
  expect(mockEndListeners.size).toBe(0);
  expect(mockAppListeners.size).toBe(0);
});

test('Inbox uses the existing single call socket, reloads actual unread on coalesced frames and reconnect', async () => {
  await act(async () => { tree = create(<App />); });
  expect(mockFactory).toHaveBeenCalledTimes(1);
  expect(mockSockets[0].connect).toHaveBeenCalledTimes(1);
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(inbox.items).toEqual(page.conversations);
  expect(mockToken).toHaveBeenCalledWith({ userId: A.userId, kind: 'account' });

  page = { conversations: [convo(C2, 4), convo(C1, 1)], nextCursor: null };
  await act(async () => {
    mockSockets[0].transition('online');
    mockSockets[0].emit(msg);
    mockSockets[0].emit(msg);
    mockSockets[0].emit({ t: 'conv' } as WsServerFrame);
    mockSockets[0].emit({ t: 'typing' } as WsServerFrame); // not a list invalidation
    invalidateInboxFromRealtime(B.userId, msg); // another owner
    jest.advanceTimersByTime(1999);
  });
  expect(mockRequest).toHaveBeenCalledTimes(1);
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(mockRequest).toHaveBeenCalledTimes(2);
  expect(inbox.items).toEqual(page.conversations); // API data, not incremented frame guess
  expect(mockFactory).toHaveBeenCalledTimes(1);

  page = { conversations: [convo(C1, 9)], nextCursor: null };
  await act(async () => {
    mockSockets[0].transition('offline');
    mockSockets[0].transition('online');
    jest.advanceTimersByTime(2000);
  });
  expect(mockRequest).toHaveBeenCalledTimes(3);
  expect(inbox.items).toEqual(page.conversations);

  // Existing call invite/end callbacks still work and never refresh inbox.
  await act(async () => { mockSockets[0].emit(call); });
  expect(incoming.invite).toEqual(call);
  await act(async () => { mockSockets[0].emit({ t: 'call.end', callId: C3 } as WsServerFrame); });
  expect(incoming.invite).toBeUndefined();
  await act(async () => { jest.advanceTimersByTime(2000); });
  expect(mockRequest).toHaveBeenCalledTimes(3);
});

test('manual pagination keeps server cursor and deduplicates page IDs; manual refresh remains real', async () => {
  await act(async () => { tree = create(<App />); });
  expect(inbox.cursor).toBe('page-2');
  await act(async () => { inbox.load('page-2'); });
  expect(mockRequest.mock.calls.map(([url]) => url)).toEqual([
    '/v1/chat/conversations', '/v1/chat/conversations?cursor=page-2',
  ]);
  expect(inbox.items).toEqual([convo(C1, 0), convo(C2, 0)]);
  expect(inbox.cursor).toBeNull();
  await act(async () => { inbox.load('page-2'); });
  expect(mockRequest).toHaveBeenCalledTimes(2);
  page = { conversations: [convo(C3, 2)], nextCursor: null };
  await act(async () => { inbox.load(); });
  expect(inbox.items).toEqual(page.conversations);
});

test('the inbox socket renews the token it used and cannot refresh after the owner changes', async () => {
  await act(async () => { tree = create(<App />); });
  const { getToken, refreshToken } = mockFactory.mock.calls[0][0];
  expect(await getToken?.()).toBe(A.userId);
  expect(await refreshToken?.()).toBe('renewed-token');
  expect(mockAccountToken).toHaveBeenLastCalledWith(A.userId, A.userId);

  await act(async () => { ownerChanged(B); });
  const before = mockAccountToken.mock.calls.length;
  expect(await refreshToken?.()).toBeNull();
  expect(mockAccountToken).toHaveBeenCalledTimes(before);
});

test('background and hidden route cancel scheduled/inflight reads; return foreground reads real data', async () => {
  await act(async () => { tree = create(<App />); });
  await act(async () => {
    mockSockets[0].emit(msg);
    appState('background');
    jest.advanceTimersByTime(5000);
  });
  expect(inbox.items).toBeUndefined();
  expect(mockRequest).toHaveBeenCalledTimes(1);
  page = { conversations: [convo(C2, 5)], nextCursor: null };
  await act(async () => { appState('active'); });
  expect(inbox.items).toEqual(page.conversations);
  expect(mockRequest).toHaveBeenCalledTimes(2);

  await act(async () => { mockSockets[0].emit(msg); tree!.update(<App showInbox={false} />); });
  await act(async () => { jest.advanceTimersByTime(5000); mockSockets[0].emit(msg); jest.advanceTimersByTime(5000); });
  expect(mockRequest).toHaveBeenCalledTimes(2);
  expect(mockFactory).toHaveBeenCalledTimes(1); // call socket preserved
});

test('wrong owner and late response cannot rehydrate closed inbox or old owner token', async () => {
  let finish!: (value: unknown) => void;
  let old!: Req;
  mockRequest.mockImplementationOnce(async (_url: string, options: Req) => {
    expect(await options.getToken()).toBe(A.userId);
    old = options;
    return new Promise(resolve => { finish = resolve; });
  });
  await act(async () => { tree = create(<App />); });
  expect(old.signal.aborted).toBe(false);
  await act(async () => {
    ownerChanged(B);
    finish({ conversations: [convo(C1, 10)], nextCursor: null });
    jest.advanceTimersByTime(5000);
  });
  expect(old.signal.aborted).toBe(true);
  expect(inbox.items).toBeUndefined();
  await expect(old.getToken()).rejects.toThrow('Inbox owner changed');
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(mockSockets[0].close).toHaveBeenCalledTimes(1);
  // A new Gate-mounted inbox uses current owner after re-entry, not the prior view.
  await act(async () => { tree!.update(<App showInbox={false} />); });
  page = { conversations: [convo(C3, 2)], nextCursor: null };
  await act(async () => { tree!.update(<App />); });
  expect(inbox.items).toEqual(page.conversations);
  expect(mockToken).toHaveBeenLastCalledWith({ userId: B.userId, kind: 'account' });
});

test('failed read shows real error and retry; blocked session never requests another owner', async () => {
  mockRequest.mockRejectedValueOnce(Error('offline'));
  await act(async () => { tree = create(<App />); });
  expect(inbox.notice).toBe('Actual load error');
  await act(async () => { inbox.load(); });
  expect(inbox.notice).toBe('');
  expect(inbox.items).toEqual(page.conversations);
  mockBlocked = 'pending-deletion';
  await act(async () => { await Promise.all([...mockEndListeners].map(fn => fn())); });
  expect(inbox.items).toBeUndefined();
  await act(async () => { inbox.load(); jest.advanceTimersByTime(5000); });
  expect(mockRequest).toHaveBeenCalledTimes(2);
});
