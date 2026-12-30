/// <reference types="node" />
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { request } from 'node:http';
import { readFile } from 'node:fs/promises';

let mockLang: 'vi' | 'en' = 'vi';
const mockCapability = jest.fn<Promise<boolean>, [AbortSignal?]>();
const mockForgot = jest.fn<Promise<void>, [string]>();
const mockResetEmail = jest.fn<Promise<void>, [string, string, string]>();
const mockResetBackup = jest.fn<Promise<{ backupCode: string }>, [string, string, string]>();
const mockCopy = jest.fn();

jest.mock('react-native', () => {
  const { createElement } = require('react');
  return {
    Image: 'Image', TextInput: 'TextInput', Text: 'Text', View: 'View',
    Keyboard: { dismiss: jest.fn() },
    Platform: { OS: 'android' },
    Pressable: ({ children, ...props }: { children?: React.ReactNode | ((state: { pressed: boolean }) => React.ReactNode) }) =>
      createElement('Pressable', props, typeof children === 'function' ? children({ pressed: false }) : children),
    StyleSheet: { create: <T,>(styles: T): T => styles, absoluteFill: {} },
  };
});
jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: mockLang }),
  getDeviceSettings: () => ({ uiLanguage: mockLang }),
}));
jest.mock('../src/auth/sensitiveClipboard', () => ({ copySensitive: (text: string) => mockCopy(text) }));
jest.mock('../src/auth/session', () => ({
  session: {
    forgotPassword: (who: string) => mockForgot(who),
    resetPasswordWithEmail: (who: string, code: string, password: string) => mockResetEmail(who, code, password),
    resetPasswordWithBackup: (who: string, code: string, password: string) => mockResetBackup(who, code, password),
  },
}));
jest.mock('@vietlearning/api-client/session', () => ({
  ...jest.requireActual('@vietlearning/api-client/session'),
  fetchEmailResetAvailable: (signal?: AbortSignal) => mockCapability(signal),
}));

import { ForgotPasswordForm } from '../src/auth-ui/ForgotPasswordForm';
import { configureGateway } from '@vietlearning/api-client/config';
import type * as SessionApi from '@vietlearning/api-client/session';

let tree: ReactTestRenderer | undefined;
let onBack: jest.Mock;
const neutralVi = 'Đã tiếp nhận yêu cầu. Nếu tài khoản có email khôi phục và hệ thống gửi được, bạn sẽ nhận mã có hiệu lực 10 phút. Không thấy mã? Kiểm tra thư rác hoặc dùng mã dự phòng.';
const neutralEn = 'Request received. If your account has a recovery email and the system can send mail, you will receive a code valid for 10 minutes. No code? Check spam or use your backup code.';

function button(id: string) {
  return tree!.root.findAllByType('Pressable' as never).find(n => n.props.testID === id);
}
function field(id: string) {
  return tree!.root.findAllByType('TextInput' as never).find(n => n.props.testID === id);
}
function text(): string {
  return tree!.root.findAllByType('Text' as never)
    .flatMap(n => n.children.filter(c => typeof c === 'string')).join(' ');
}
async function mount() {
  await act(async () => { tree = create(<ForgotPasswordForm onBack={onBack} />); });
}
async function press(id: string) {
  const b = button(id)!;
  expect(b).toBeDefined();
  expect(Boolean(b.props.disabled)).toBe(false);
  await act(async () => { b.props.onPress(); });
}
async function enter(id: string, value: string) {
  const f = field(id)!;
  expect(f).toBeDefined();
  expect(f.props.editable).toBe(true);
  await act(async () => { f.props.onChangeText(value); });
}
async function emailSetup(identifier = 'demo.user') {
  mockCapability.mockResolvedValue(true);
  await mount();
  await press('forgot-method-email');
  await enter('forgot-email-identifier', identifier);
  await press('forgot-email-send');
}
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { resolve, promise };
}
beforeEach(() => {
  jest.clearAllMocks();
  mockLang = 'vi';
  mockCapability.mockResolvedValue(false);
  mockForgot.mockResolvedValue(undefined);
  mockResetEmail.mockResolvedValue(undefined);
  mockResetBackup.mockResolvedValue({ backupCode: 'TEST-FIXTURE-CODE' });
  onBack = jest.fn();
});
afterEach(async () => {
  if (tree) await act(async () => { tree!.unmount(); });
  tree = undefined;
});

test.each([
  ['vi', 'Dùng mã dự phòng bạn đã lưu để đặt lại mật khẩu.', 'Mã dự phòng mới'],
  ['en', 'Use your saved backup code to reset your password.', 'New backup code'],
] as const)('backup always works and does not advertise unavailable email (%s)', async (language, intro, heading) => {
  mockLang = language;
  await mount();
  expect(text()).toContain(intro);
  expect(button('forgot-method-email')).toBeUndefined();
  expect(button('forgot-method-backup')).toBeUndefined();
  await enter('forgot-username', 'demo.user');
  await enter('forgot-backup-code', 'fixture-backup');
  await enter('forgot-backup-password', 'New-Synthetic-Password9');
  await press('forgot-backup-submit');
  expect(mockResetBackup).toHaveBeenCalledWith('demo.user', 'fixture-backup', 'New-Synthetic-Password9');
  expect(text()).toContain(heading);
  expect(text()).toContain('TEST-FIXTURE-CODE');
  expect(mockForgot).not.toHaveBeenCalled();
  expect(mockResetEmail).not.toHaveBeenCalled();
});

test('capability is fail-closed while pending, requires verified true, and is aborted on unmount', async () => {
  const pending = deferred<boolean>();
  mockCapability.mockReturnValue(pending.promise);
  await mount();
  expect(button('forgot-method-email')).toBeUndefined();
  expect(field('forgot-username')).toBeDefined();
  const signal = mockCapability.mock.calls[0][0]!;
  expect(signal.aborted).toBe(false);
  await act(async () => { pending.resolve(true); });
  expect(button('forgot-method-email')).toBeDefined();
  expect(button('forgot-method-backup')?.props.accessibilityState.selected).toBe(true);
  await act(async () => { tree!.unmount(); });
  tree = undefined;
  expect(signal.aborted).toBe(true);
  const pending2 = deferred<boolean>();
  mockCapability.mockReturnValue(pending2.promise);
  await mount();
  const signal2 = mockCapability.mock.calls.at(-1)![0]!;
  await act(async () => { tree!.unmount(); pending2.resolve(true); });
  tree = undefined;
  expect(signal2.aborted).toBe(true);
});

test('old/unreachable Gateway keeps backup visible; no email request made', async () => {
  mockCapability.mockRejectedValue(new Error('older server'));
  await mount();
  expect(button('forgot-method-email')).toBeUndefined();
  expect(field('forgot-backup-code')).toBeDefined();
  expect(text()).not.toContain('email đã gắn');
  expect(mockForgot).not.toHaveBeenCalled();
});

test.each([['vi', neutralVi], ['en', neutralEn]] as const)('email request copy is conditional and account-neutral; actual completion only after reset (%s)', async (language, copy) => {
  mockLang = language;
  await emailSetup('  demo.user  ');
  expect(mockForgot).toHaveBeenCalledWith('demo.user');
  expect(text()).toContain(copy);
  expect(button('forgot-email-submit')?.props.disabled).toBe(true);
  await enter('forgot-email-code', '1a23456abc');
  expect(field('forgot-email-code')?.props.value).toBe('123456');
  await enter('forgot-email-password', 'New-Synthetic-Password9');
  await press('forgot-email-submit');
  expect(mockResetEmail).toHaveBeenCalledWith('demo.user', '123456', 'New-Synthetic-Password9');
  expect(button('forgot-done')).toBeDefined();
  expect(text()).not.toContain('TEST-FIXTURE-CODE');
  await press('forgot-done');
  expect(onBack).toHaveBeenCalledTimes(1);
});

test('duplicate request is rejected; resend discards stale code and changing identifier requires a new request', async () => {
  mockCapability.mockResolvedValue(true);
  const pending = deferred<void>();
  mockForgot.mockReturnValueOnce(pending.promise);
  await mount();
  await press('forgot-method-email');
  await enter('forgot-email-identifier', 'demo.user');
  const send = button('forgot-email-send')!.props.onPress;
  await act(async () => { send(); send(); });
  expect(mockForgot).toHaveBeenCalledTimes(1);
  expect(button('forgot-method-backup')?.props.disabled).toBe(true);
  expect(field('forgot-email-identifier')?.props.editable).toBe(false);
  expect(field('forgot-email-code')).toBeUndefined();
  await act(async () => pending.resolve());
  await enter('forgot-email-code', '654321');
  await enter('forgot-email-password', 'New-Synthetic-Password9');
  await press('forgot-email-resend');
  expect(mockForgot).toHaveBeenCalledTimes(2);
  expect(field('forgot-email-code')?.props.value).toBe('');
  expect(button('forgot-email-submit')?.props.disabled).toBe(true);
  await enter('forgot-email-identifier', 'someone.else');
  expect(field('forgot-email-code')).toBeUndefined();
  expect(field('forgot-email-password')).toBeUndefined();
  await press('forgot-email-send');
  expect(mockForgot).toHaveBeenLastCalledWith('someone.else');
  await press('forgot-method-backup');
  await press('forgot-method-email');
  expect(field('forgot-email-code')).toBeUndefined();
});

test.each(['otp_invalid','otp_expired','otp_locked','invalid_credentials'])('reset error %s has identical neutral copy', async code => {
  mockResetEmail.mockRejectedValueOnce({ code });
  await emailSetup();
  await enter('forgot-email-code', '123456');
  await enter('forgot-email-password', 'New-Synthetic-Password9');
  await press('forgot-email-submit');
  expect(text()).toContain('Mã không đúng hoặc đã hết hạn, hãy xin mã mới.');
  expect(button('forgot-done')).toBeUndefined();
  expect(button('forgot-method-backup')).toBeDefined();
});

test('short password rejects locally and network failure does not claim a code was sent', async () => {
  mockCapability.mockResolvedValue(true);
  mockForgot.mockRejectedValueOnce({ kind: 'offline' });
  await mount();
  await press('forgot-method-email');
  await enter('forgot-email-identifier', 'demo.user');
  await press('forgot-email-send');
  expect(text()).toContain('Không có kết nối mạng');
  expect(text()).not.toContain(neutralVi);
  expect(field('forgot-email-code')).toBeUndefined();
  await press('forgot-email-send');
  await enter('forgot-email-code', '123456');
  await enter('forgot-email-password', 'short');
  await press('forgot-email-submit');
  expect(text()).toContain('Mật khẩu cần từ 8 ký tự');
  expect(mockResetEmail).not.toHaveBeenCalled();
});

// Optional explicit integration environment: an isolated actual Gateway with injected synthetic mailbox, never production.
const fixtureBase = process.env.RN_RECOVERY_TEST_GATEWAY;
if (fixtureBase) test('real RN form via HTTP: capability, neutral unknown user, mailbox code, wrong code and successful login', async () => {
  const user = process.env.RN_RECOVERY_TEST_USER!;
  const mailbox = process.env.RN_RECOVERY_TEST_MAILBOX!;
  const newPassword = 'RN-Synthetic-New-Password9';
  expect(/^http:\/\/127\.0\.0\.1:\d+$/.test(fixtureBase)).toBe(true);
  expect(user.startsWith('rnrecover')).toBe(true);
  expect(mailbox.includes('rn-recovery-fixture-')).toBe(true);
  const realApi = jest.requireActual<typeof SessionApi>('@vietlearning/api-client/session');
  const storage = new Map<string, string>();
  const originalFetch = global.fetch;
  const localFetch = (url: string, init: RequestInit = {}) => new Promise<Response>((resolve, reject) => {
    if (!url.startsWith(fixtureBase + '/')) return reject(new Error('fixture requires exact loopback base'));
    const req = request(url, { method: init.method, headers: init.headers as Record<string, string>, signal: init.signal ?? undefined }, res => {
      const chunks: Buffer[] = [];
      res.on('data', chunk => chunks.push(chunk)); res.on('error', reject);
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: res.statusCode!, ok: res.statusCode! >= 200 && res.statusCode! < 300,
          json: async () => JSON.parse(body), text: async () => body,
        } as Response);
      });
    });
    req.on('error', reject);
    req.end(typeof init.body === 'string' ? init.body : undefined);
  });
  global.fetch = localFetch as typeof fetch;
  configureGateway({ baseUrl: fixtureBase, storage: {
    get: async k => storage.get(k) ?? null, set: async (k,v) => { storage.set(k,v); }, remove: async k => { storage.delete(k); },
  } });
  const realSession = realApi.getAuthSession();
  mockCapability.mockImplementation(signal => realApi.fetchEmailResetAvailable(signal));
  mockForgot.mockImplementation(who => realSession.forgotPassword(who));
  mockResetEmail.mockImplementation((who, code, pw) => realSession.resetPasswordWithEmail(who, code, pw));
  async function waitUntil(check: () => boolean) {
    for (let i=0; i<150; i++) {
      if (check()) return;
      await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    }
    throw new Error('Fixture UI transition timed out');
  }
  async function readMailbox(): Promise<{ generation: number; code: string }> {
    return JSON.parse(await readFile(mailbox, 'utf8'));
  }
  try {
    const initial = await readMailbox();
    await mount();
    await waitUntil(() => !!button('forgot-method-email'));
    await press('forgot-method-email');
    await enter('forgot-email-identifier', 'unknown.fixture.user');
    await press('forgot-email-send');
    await waitUntil(() => !!field('forgot-email-code'));
    expect(text()).toContain(neutralVi);
    expect((await readMailbox()).generation).toBe(initial.generation);
    await enter('forgot-email-identifier', user);
    await press('forgot-email-send');
    await waitUntil(() => !!field('forgot-email-code'));
    expect(text()).toContain(neutralVi);
    let latest = await readMailbox();
    for (let i=0; i<150 && latest.generation <= initial.generation; i++) {
      await new Promise(r=>setTimeout(r,20)); latest=await readMailbox();
    }
    expect(latest.generation).toBeGreaterThan(initial.generation);
    expect(/^\d{6}$/.test(latest.code)).toBe(true);
    await enter('forgot-email-code', latest.code === '999999' ? '888888' : '999999');
    await enter('forgot-email-password', newPassword);
    await press('forgot-email-submit');
    await waitUntil(() => text().includes('Mã không đúng hoặc đã hết hạn'));
    await enter('forgot-email-code', latest.code);
    await press('forgot-email-submit');
    await waitUntil(() => !!button('forgot-done'));
    const login = await realSession.login(user, newPassword);
    expect(Boolean(login.accessToken)).toBe(true);
  } finally {
    global.fetch = originalFetch;
  }
}, 30_000);
