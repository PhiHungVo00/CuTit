import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { AuthUser } from '../src/auth/session';

const A = '00000000-0000-4000-8000-000000000001';
const B = '00000000-0000-4000-8000-000000000002';
const account = (userId: string): AuthUser => ({ userId, kind: 'account', recoveryCode: null, providers: [] });
let mockOwner: AuthUser | null = account(A);
let mockNative = false;
let mockHasAvatar = false;
const mockUserListeners = new Set<() => void>();
const mockBeforeEnd = new Set<() => Promise<void>>();
const mockGetToken = jest.fn(async (_owner: string, _rejected?: string) => 'synthetic-token');
const mockExport = jest.fn();
const mockSend = jest.fn();

jest.mock('react-native', () => {
  const { createElement } = require('react');
  return {
    NativeModules: {}, Image: 'Image', ScrollView: 'ScrollView',
    Text: 'Text', View: 'View', TextInput: 'TextInput',
    StyleSheet: { create: <T,>(styles: T): T => styles },
    Pressable: ({ children, ...props }: { children?: React.ReactNode | ((state: { pressed: boolean }) => React.ReactNode) }) =>
      createElement('Pressable', props, typeof children === 'function' ? children({ pressed: false }) : children),
  };
});
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Path: 'Path' }));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/more/MoreParts', () => ({ MoreIcon: 'MoreIcon' }));
jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: 'vi' }), getDeviceSettings: () => ({ uiLanguage: 'vi' }),
}));
jest.mock('../src/auth/session', () => ({
  authErrorMessage: () => 'synthetic error',
  session: {
    info: async () => mockOwner, blockedReason: () => null,
    getAccountToken: (owner: string, rejected?: string) => mockGetToken(owner, rejected),
    getUserToken: (owner: AuthUser, rejected?: string) => mockGetToken(owner.userId, rejected),
    onUserChange: (fn: () => void) => { mockUserListeners.add(fn); return () => mockUserListeners.delete(fn); },
    onBeforeEnd: (fn: () => Promise<void>) => { mockBeforeEnd.add(fn); return () => mockBeforeEnd.delete(fn); },
  }
}));
jest.mock('@vietlearning/api-client', () => ({ send: (...args: unknown[]) => mockSend(...args) }));
jest.mock('../src/profile/chibiArt', () => {
  const actual = jest.requireActual('../src/profile/chibiArt');
  return { ...actual,
    get hasNativeChibi() { return mockNative; },
    exportChibiJpegBase64: (...args: unknown[]) => mockExport(...args),
    getCachedChibiPreview: () => undefined,
    renderChibiPreview: async () => 'data:image/png;base64,c3ludGhldGlj',
  };
});

import { AvatarPage } from '../src/profile/AvatarPage';
import { avatarPresets, encodeChibi } from '../src/profile/chibiArt';
import presets from '../src/profile/avatarPresets.json';
import { AvatarPutBodySchema } from '@vietlearning/contracts/api/avatar';

const previousReader = global.FileReader;
const fakeReader = class {
  onload?: () => void;
  result?: string;
  readAsDataURL() { this.result = 'data:image/webp;base64,cXNh'; this.onload?.(); }
};
let tree: ReactTestRenderer;
const onBack = jest.fn();
const mutations = () => mockSend.mock.calls.filter(([, method]) => method !== 'GET');
const buttons = () => tree.root.findAllByType('Pressable' as never);
const byId = (id: string) => buttons().find(n => n.props.testID === id)!;
const byText = (label: string) => buttons().find(n => n.findAllByType('Text' as never).some(t => t.children.includes(label)))!;
const saveButton = () => byText('Lưu làm ảnh đại diện');
const select = async (id: string) => { await act(async () => { byId(id).props.onPress(); }); };
const pressSave = async () => { await act(async () => { saveButton().props.onPress(); }); };
const mount = async () => { await act(async () => { tree = create(<AvatarPage onBack={onBack} open={jest.fn()} />); }); };
const signalOwnerChange = (user: AuthUser | null) => { mockOwner = user; for (const fn of [...mockUserListeners]) fn(); };
beforeEach(() => {
  mockOwner = account(A); mockNative = false; mockHasAvatar = false;
  mockUserListeners.clear(); mockBeforeEnd.clear();
  mockGetToken.mockClear(); mockExport.mockReset(); mockSend.mockReset(); onBack.mockClear();
  Object.defineProperty(global, 'FileReader', { configurable: true, writable: true, value: fakeReader });
  mockSend.mockImplementation(async (_path, method, _body, _signal, _accept, _retry, auth) => {
    if (auth?.getToken) await auth.getToken();
    return method === 'GET' && mockHasAvatar ? { status: 200, blob: async () => ({}) } : { status: 204 };
  });
});
afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
  Object.defineProperty(global, 'FileReader', { configurable: true, writable: true, value: previousReader });
});

test.each([['hair', 5], ['face', 2], ['outfit', 3], ['accessory', 1], ['backdrop', 3]])(
  'no native renderer: unsupported custom %s=%i is never saved, even through the handler',
  async (category, value) => {
    await mount();
    await select('avatar-tab-' + category);
    await select('avatar-option-' + category + '-' + value);
    const button = saveButton();
    const disabled = button.props.disabled;
    expect(tree.root.findAllByType('Image' as never).some(n => n.props.accessibilityLabel === 'Xem trước nhân vật')).toBe(false);
    await act(async () => { button.props.onPress(); });
    expect(mutations().length).toBe(0);
    expect(disabled).toBe(true);
    expect(onBack).not.toHaveBeenCalled();
  },
);

test.each([0, 1, 2, 3])('native absent: exact preset %i sends its genuine bundled image and matching recipe', async index => {
  await mount();
  await select('avatar-option-preset-' + index);
  expect(saveButton().props.disabled).toBeFalsy();
  await pressSave();
  expect(mutations().length).toBe(1);
  const [_path, method, body, signal] = mutations()[0];
  expect(method).toBe('PUT');
  const parsed = AvatarPutBodySchema.parse(body);
  expect(parsed.image === presets[index].image).toBe(true);
  expect(parsed.chibi).toBe(encodeChibi(avatarPresets[index]));
  expect(presets[index].recipe).toBe(parsed.chibi);
  expect(presets[index].mime).toBe('image/jpeg');
  expect(parsed.image.startsWith('/9j/')).toBe(true);
  expect(tree.root.findAllByType('Image' as never).some(n =>
    n.props.accessibilityLabel === 'Xem trước nhân vật' &&
    n.props.source.uri === 'data:image/jpeg;base64,' + parsed.image)).toBe(true);
  expect(signal).toBeInstanceOf(AbortSignal);
  expect(mockGetToken).toHaveBeenCalledWith(A, undefined);
  expect(onBack).toHaveBeenCalledTimes(1);
});

test('native export rejected never substitutes a bundled image or signals success', async () => {
  mockNative = true;
  mockExport.mockRejectedValueOnce(new Error('render failed'));
  await mount();
  await select('avatar-tab-hair');
  await select('avatar-option-hair-6');
  await pressSave();
  expect(mockExport).toHaveBeenCalledTimes(1);
  expect(mutations().length).toBe(0);
  expect(onBack).not.toHaveBeenCalled();
});

test('an owner generation change during real export rejects stale bytes even for A→B→A', async () => {
  mockNative = true;
  let finish!: (image: string) => void;
  const started = new Promise<void>(resolve => {
    mockExport.mockImplementationOnce(() => { resolve(); return new Promise<string>(r => { finish = r; }); });
  });
  await mount();
  await select('avatar-tab-hair');
  await select('avatar-option-hair-6');
  await act(async () => { saveButton().props.onPress(); await started; });
  await act(async () => { signalOwnerChange(account(B)); signalOwnerChange(account(A)); });
  await act(async () => { finish(presets[0].image); });
  expect(mutations().length).toBe(0);
  expect(onBack).not.toHaveBeenCalled();
});

test('before-end cancels an in-flight DELETE and never reports stale success', async () => {
  mockHasAvatar = true;
  let resolveRequest!: (value: { status: number }) => void;
  let delivered!: () => void;
  const started = new Promise<void>(resolve => { delivered = resolve; });
  mockSend.mockImplementation(async (_path, method, _body, _signal, _accept, _retry, auth) => {
    await auth.getToken();
    if (method === 'GET') return { status: 200, blob: async () => ({}) };
    delivered(); return new Promise(resolve => { resolveRequest = resolve; });
  });
  await mount();
  await act(async () => { byText('Xóa ảnh').props.onPress(); await started; });
  const signal = mutations()[0][3];
  await act(async () => { await Promise.all([...mockBeforeEnd].map(fn => fn())); });
  await act(async () => { resolveRequest({ status: 204 }); });
  expect(signal?.aborted).toBe(true);
  expect(onBack).not.toHaveBeenCalled();
});

test('bound token refuses a refresh after an owner generation switch, never navigates on stale response', async () => {
  mockSend.mockImplementation(async (_path, method, _body, _signal, _accept, _retry, auth) => {
    await auth.getToken();
    if (method === 'GET') return { status: 204 };
    signalOwnerChange(account(B));
    signalOwnerChange(account(A));
    await auth.getToken('synthetic-token');
    return { status: 204 };
  });
  await mount();
  await pressSave();
  expect(mutations().length).toBe(1); // already-dispatched initial PUT, no second authorization
  expect(mockGetToken.mock.calls.filter(([, rejected]) => rejected === 'synthetic-token')).toHaveLength(0);
  expect(mutations()[0][3].aborted).toBe(true);
  expect(onBack).not.toHaveBeenCalled();
});
