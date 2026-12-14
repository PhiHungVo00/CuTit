// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  info: vi.fn(),
  getAccountToken: vi.fn(),
  createOutbox: vi.fn(),
  createSocialRest: vi.fn((_getToken?: (rejected?: string) => Promise<string>) => ({})),
  closeRealtime: vi.fn(),
  rt: { state: 'idle' as string }
}));

vi.mock('@vietlearning/api-client/session', () => ({
  AUTH_STORAGE_KEY: 'becutit.auth',
  getAuthSession: () => ({ ...mocks, blockedReason: () => null, onUserChange: vi.fn() })
}));
vi.mock('@vietlearning/api-client/social', () => ({
  createDefaultStore: (id: string) => id,
  createOutbox: mocks.createOutbox,
  createSocialRest: mocks.createSocialRest,
  createRealtime: () => Object.assign(mocks.rt, { close: mocks.closeRealtime, on: vi.fn(() => () => undefined), onState: vi.fn(() => () => undefined) })
}));
vi.mock('./adapter', () => ({ adaptSocialClient: ({ outbox }: { outbox: unknown }) => ({ outbox }) }));

it('closes the previous outbox and binds the new account after a storage change', async () => {
  const close = vi.fn();
  mocks.createOutbox.mockImplementation(() => ({ close }));
  mocks.info.mockResolvedValue({ kind: 'account', userId: 'first' });
  const { getSocialSnapshot } = await import('./client');
  getSocialSnapshot();
  await vi.waitFor(() => expect(mocks.createOutbox).toHaveBeenCalledWith(expect.objectContaining({ store: 'first' })));
  const first = getSocialSnapshot();

  mocks.info.mockResolvedValue({ kind: 'account', userId: 'second' });
  window.dispatchEvent(new StorageEvent('storage', { key: 'becutit.auth' }));
  await vi.waitFor(() => expect(mocks.createOutbox).toHaveBeenCalledWith(expect.objectContaining({ store: 'second' })));
  expect(close).toHaveBeenCalledOnce();
  expect(getSocialSnapshot().revision).toBeGreaterThan(first.revision);
  const getToken = mocks.createSocialRest.mock.lastCall?.[0];
  await getToken?.();
  expect(mocks.getAccountToken).toHaveBeenLastCalledWith('second', undefined);
});

it('outbox coi là có mạng khi WebSocket tới Gateway đang nối, dù navigator.onLine báo mất mạng (lỗi #9 điện thoại thật)', async () => {
  mocks.createOutbox.mockImplementation(() => ({ close: vi.fn() }));
  mocks.info.mockResolvedValue({ kind: 'account', userId: 'third' });
  const { getSocialSnapshot } = await import('./client');
  getSocialSnapshot();
  window.dispatchEvent(new StorageEvent('storage', { key: 'becutit.auth' }));
  await vi.waitFor(() => expect(mocks.createOutbox).toHaveBeenCalledWith(expect.objectContaining({ store: 'third' })));
  const { online } = mocks.createOutbox.mock.lastCall![0] as { online: () => boolean };
  const nav = vi.spyOn(navigator, 'onLine', 'get');
  nav.mockReturnValue(false);
  mocks.rt.state = 'idle';
  expect(online()).toBe(false);
  mocks.rt.state = 'online';
  expect(online()).toBe(true);
  nav.mockReturnValue(true);
  mocks.rt.state = 'idle';
  expect(online()).toBe(true);
  nav.mockRestore();
});
