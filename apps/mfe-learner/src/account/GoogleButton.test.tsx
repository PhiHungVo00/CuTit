import { StrictMode } from 'react';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { learnerStore } from '@vietlearning/state';
import { AuthScreen } from './AuthScreen';
import type { AuthDeps } from './deps';
import { continueWithGoogle } from './flows';
import { makeDeps, renderAt } from './testkit';

const credential = { idToken: 'token-tu-popup-cu', nonce: 'nonce-cu' };
const flush = () => act(async () => {});
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

function setup(strict = false) {
  const f = makeDeps();
  const draw = vi.fn<AuthDeps['renderGoogleButton']>(async (el) => {
    const button = document.createElement('button');
    button.textContent = 'Google GIS';
    el.replaceChildren(button);
  });
  const deps = { ...f.deps, usesGoogleRenderedButton: () => true, renderGoogleButton: draw };
  const ui = <AuthScreen deps={deps} onDone={() => {}} />;
  return { ...f, draw, deps, mount: () => renderAt(strict ? <StrictMode>{ui}</StrictMode> : ui) };
}

beforeEach(() => {
  vi.useFakeTimers();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('nút Google trên web', () => {
  it('lấy nonce trước khi vẽ, StrictMode chỉ vẽ một nút, làm mới nửa hạn và sau thành công/lỗi', async () => {
    const f = setup(true);
    f.mount();
    await flush();
    expect(screen.getAllByRole('button', { name: 'Google GIS' })).toHaveLength(1);
    expect(f.draw).toHaveBeenCalledTimes(1);
    expect(f.session.googleNonce.mock.invocationCallOrder[0]).toBeLessThan(f.draw.mock.invocationCallOrder[0]);
    await tick(30_000);
    expect(f.draw).toHaveBeenCalledTimes(2);
    await act(async () => { f.draw.mock.lastCall![1].onCredential(credential); });
    expect(f.session.signInWithGoogle).toHaveBeenCalledWith(credential);
    expect(f.draw).toHaveBeenCalledTimes(3);
    f.session.signInWithGoogle.mockRejectedValueOnce({ code: 'google_failed' });
    await act(async () => { f.draw.mock.lastCall![1].onCredential(credential); });
    expect(f.draw).toHaveBeenCalledTimes(4);
    expect(screen.getByRole('alert').closest('form')).toBeNull();
  });

  it('tab hiện lại sau nửa hạn, vẽ lại khi đổi ngôn ngữ/bề rộng và dọn khi unmount', async () => {
    let resize!: () => void;
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: () => void) { resize = cb; }
      observe() {}
      disconnect = disconnect;
    });
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const box = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(360);
    const f = setup();
    const view = f.mount();
    await flush();
    expect(f.draw.mock.lastCall![1]).toMatchObject({ width: 360, locale: 'vi' });
    vi.setSystemTime(Date.now() + 31_000);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(f.session.googleNonce).toHaveBeenCalledTimes(2);
    box.mockReturnValue(480);
    await act(async () => { resize(); });
    expect(f.draw.mock.lastCall![1].width).toBe(400);
    await act(async () => { learnerStore.getState().setPreferences({ uiLanguage: 'en' }); });
    expect(f.draw.mock.lastCall![1].locale).toBe('en');
    expect(f.session.googleNonce).toHaveBeenCalledTimes(2);
    const callback = f.draw.mock.lastCall![1].onCredential;
    view.unmount();
    callback(credential);
    resize();
    document.dispatchEvent(new Event('visibilitychange'));
    await tick(60_000);
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(f.session.googleNonce).toHaveBeenCalledTimes(2);
    expect(f.session.signInWithGoogle).not.toHaveBeenCalled();
  });

  it('giữ nút khi làm mới ngầm lỗi và nonce còn hạn, báo lỗi khi hết hạn', async () => {
    const f = setup();
    f.mount();
    await flush();
    f.session.googleNonce.mockRejectedValue({ status: 503 });
    await tick(30_000);
    expect(screen.getByRole('button', { name: 'Google GIS' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    await tick(30_000);
    expect(f.session.googleNonce.mock.calls.length).toBeGreaterThan(2);
    expect(screen.queryByRole('button', { name: 'Google GIS' })).toBeNull();
    expect(screen.getByRole('alert').textContent).toMatch(/Google đang tạm nghỉ/);
  });

  it('lỗi tải script hiện tại nút, thử lại được và vẫn đăng nhập mật khẩu được', async () => {
    const f = setup();
    f.draw.mockRejectedValueOnce({ code: 'failed' });
    f.mount();
    await flush();
    expect(screen.getByRole('alert').textContent).toMatch(/Google/);
    expect(screen.getByRole('alert').closest('form')).toBeNull();
    const user = screen.getByLabelText('Tên đăng nhập');
    const password = screen.getByLabelText('Mật khẩu') as HTMLInputElement;
    fireEvent.change(user, { target: { value: 'mai.le' } });
    fireEvent.change(password, { target: { value: 'mat-khau-dung' } });
    await act(async () => { fireEvent.submit(password.form!); });
    expect(f.session.login).toHaveBeenCalledWith('mai.le', 'mat-khau-dung');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Thử lại' })); });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Google GIS' })).toBeTruthy();
    expect(f.session.googleNonce).toHaveBeenCalledTimes(2);
  });

  it('chỉ bận khi token về, khung nút trơ trong lúc đang đăng nhập', async () => {
    const f = setup();
    f.session.signInWithGoogle.mockImplementationOnce(() => new Promise(() => {}));
    f.mount();
    await flush();
    const frame = screen.getByRole('button', { name: 'Google GIS' }).parentElement!.parentElement!;
    fireEvent.click(screen.getByRole('button', { name: 'Google GIS' }));
    expect(frame.hasAttribute('inert')).toBe(false);
    await act(async () => { f.draw.mock.lastCall![1].onCredential(credential); });
    expect(frame.hasAttribute('inert')).toBe(true);
    expect(frame.classList.contains('google-web')).toBe(true);
  });

  it.each([
    ['needs_merge', 'Hủy', { status: 'needs_merge', mergeTicket: 'ticket', target: { hasProgress: true } }],
    ['restorable', 'Không, đăng xuất', { status: 'signed_in', restorable: { deleteAt: '2026-12-31T00:00:00.000Z' } }]
  ])('quay lại form từ %s thì lấy nonce mới', async (_kind, button, result) => {
    const f = setup();
    f.session.signInWithGoogle.mockResolvedValueOnce(result as never);
    f.mount();
    await flush();
    await act(async () => { f.draw.mock.lastCall![1].onCredential(credential); });
    expect(f.session.signInWithGoogle).toHaveBeenCalledWith(credential);
    expect(screen.queryByRole('button', { name: 'Google GIS' })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: button })); });
    expect(f.session.googleNonce).toHaveBeenCalledTimes(2);
    expect(f.draw).toHaveBeenCalledTimes(2);
  });
});

it('Google merged_elsewhere gửi credential trong mergeInto guestGone', async () => {
  const f = makeDeps({ blocked: 'merged_elsewhere' });
  await expect(continueWithGoogle(f.deps, credential)).resolves.toEqual({ type: 'done' });
  expect(f.session.signInWithGoogle).toHaveBeenCalledWith(credential);
  expect(f.engine.mergeInto).toHaveBeenCalledWith(expect.any(Function), { guestGone: true });
});

it.each([
  [{ code: 'google_no_account' }, 'Máy này chưa có tài khoản Google'],
  [{ code: 'google_failed' }, 'Chưa đăng nhập được bằng Google'],
  [{ status: 503 }, 'Google đang tạm nghỉ'],
  [{ status: 503, code: 'provider_unavailable' }, 'Google đang tạm nghỉ'],
  [{ status: 401, code: 'invalid_credentials' }, 'Google chưa xác nhận được'],
  [{ kind: 'offline' }, 'mạng'],
  [{ code: 'google_cancelled' }, null]
])('lỗi Google %j hiện dưới nút, trừ khi hủy', async (error, message) => {
  const f = makeDeps();
  f.session.signInWithGoogle.mockRejectedValueOnce(error);
  renderAt(<AuthScreen deps={f.deps} />);
  const google = screen.getByRole('button', { name: 'Tiếp tục với Google' });
  await act(async () => { fireEvent.click(google); });
  const alert = screen.queryByRole('alert');
  if (message) {
    expect(google.nextElementSibling).toBe(alert);
    expect(alert?.textContent).toContain(message);
  } else expect(alert).toBeNull();
});
