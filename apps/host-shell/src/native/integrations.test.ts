// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { App, type BackButtonListenerEvent } from '@capacitor/app';
import { attachNative } from './integrations';

vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(), exitApp: vi.fn() } }));
vi.mock('@capacitor/splash-screen', () => ({ SplashScreen: { hide: vi.fn() } }));
vi.mock('@capacitor/core', () => ({ registerPlugin: vi.fn(() => ({})) }));

const navigateBack = vi.fn();
let back: (event: BackButtonListenerEvent) => void;

beforeAll(async () => {
  await attachNative(navigateBack);
  const [eventName, listener] = vi.mocked(App.addListener).mock.calls[0]!;
  expect(eventName).toBe('backButton');
  back = listener as typeof back;
});

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  document.body.replaceChildren();
});

function createDialog() {
  const dialog = document.createElement('dialog');
  dialog.close = vi.fn(() => { dialog.open = false; });
  document.body.append(dialog);
  return dialog;
}

function expectBackConsumed() {
  expect(navigateBack).not.toHaveBeenCalled();
  expect(App.exitApp).not.toHaveBeenCalled();
}

it('exits from the home page when no dialog is open', () => {
  createDialog();
  back({ canGoBack: true });
  expect(App.exitApp).toHaveBeenCalledOnce();
  expect(navigateBack).not.toHaveBeenCalled();
});

it('navigates back from another page when no dialog is open', () => {
  window.history.replaceState(null, '', '/luyen-tap');
  back({ canGoBack: true });
  expect(navigateBack).toHaveBeenCalledOnce();
  expect(App.exitApp).not.toHaveBeenCalled();
});

it('sends a cancelable, non-bubbling cancel and respects preventDefault', () => {
  const dialog = createDialog();
  dialog.open = true;
  const cancel = vi.fn((event: Event) => event.preventDefault());
  dialog.addEventListener('cancel', cancel);

  back({ canGoBack: true });

  expect(cancel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ cancelable: true, bubbles: false }));
  expect(dialog.close).not.toHaveBeenCalled();
  expect(dialog.open).toBe(true);
  expectBackConsumed();
});

it('closes the dialog when cancel is not prevented', () => {
  window.history.replaceState(null, '', '/luyen-tap');
  const dialog = createDialog();
  dialog.open = true;
  const cancel = vi.fn();
  dialog.addEventListener('cancel', cancel);

  back({ canGoBack: true });

  expect(cancel).toHaveBeenCalledOnce();
  expect(dialog.close).toHaveBeenCalledOnce();
  expect(dialog.open).toBe(false);
  expectBackConsumed();
});

it('cancels only the focused (last opened) dialog, even when it comes first in the DOM', () => {
  const upper = createDialog();
  const lower = createDialog();
  const upperCancel = vi.fn();
  const lowerCancel = vi.fn();
  upper.addEventListener('cancel', upperCancel);
  lower.addEventListener('cancel', lowerCancel);
  lower.open = true;
  upper.open = true;
  upper.tabIndex = -1;
  upper.focus();

  back({ canGoBack: false });

  expect(upperCancel).toHaveBeenCalledOnce();
  expect(lowerCancel).not.toHaveBeenCalled();
  expect(lower.open).toBe(true);
  expectBackConsumed();
});

it('does nothing when app:back is prevented', () => {
  const dialog = createDialog();
  dialog.open = true;
  const cancel = vi.fn();
  dialog.addEventListener('cancel', cancel);
  window.addEventListener('app:back', (event) => event.preventDefault(), { once: true });

  back({ canGoBack: true });

  expect(cancel).not.toHaveBeenCalled();
  expect(dialog.close).not.toHaveBeenCalled();
  expectBackConsumed();
});
