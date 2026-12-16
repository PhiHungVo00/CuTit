// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

const mocks = vi.hoisted(() => ({
  info: vi.fn(),
  getAccountToken: vi.fn(),
  createOutbox: vi.fn(),
  createSocialRest: vi.fn((_getToken?: (rejected?: string) => Promise<string>) => ({
    getSocialMe: async () => ({ chatAvailable: true, ineligible: null, handle: 'minh' })
  })),
  closeRealtime: vi.fn()
}));

vi.mock('@vietlearning/api-client/session', () => ({
  AUTH_STORAGE_KEY: 'becutit.auth',
  getAuthSession: () => ({ ...mocks, blockedReason: () => null, onUserChange: vi.fn() })
}));
vi.mock('@vietlearning/api-client/social', () => ({
  createDefaultStore: (id: string) => id,
  createOutbox: mocks.createOutbox,
  createSocialRest: mocks.createSocialRest,
  createRealtime: () => ({ close: mocks.closeRealtime, on: vi.fn(() => () => undefined), onState: vi.fn(() => () => undefined) })
}));
vi.mock('./adapter', () => ({
  adaptSocialClient: ({ outbox, rest }: { outbox: unknown; rest: { getSocialMe: () => Promise<unknown> } }) => ({ outbox, rest: { me: rest.getSocialMe } })
}));

it('leaves queued messages untouched when opening a friend invite with chat disabled', async () => {
  vi.stubEnv('VITE_CHAT_ENABLED', 'false');
  mocks.info.mockResolvedValue({ kind: 'account', userId: 'first' });
  const { getSocialSnapshot } = await import('./client');
  getSocialSnapshot();
  await vi.waitFor(() => expect(getSocialSnapshot().revision).toBeGreaterThan(0));
  window.dispatchEvent(new Event('online'));
  expect(mocks.createOutbox).not.toHaveBeenCalled();
  // Máy chủ bật nhưng build tắt: Tìm bạn còn dùng được, không phát tín hiệu mời quyền chat.
  expect(await getSocialSnapshot().client.rest.me()).toMatchObject({ chatAvailable: false, ineligible: null, handle: 'minh' });
});

it('closes the previous outbox and binds the new account after a storage change', async () => {
  vi.stubEnv('VITE_CHAT_ENABLED', 'true');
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
