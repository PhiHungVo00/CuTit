import { afterEach, describe, expect, it, vi } from 'vitest';

type G = { webkit?: unknown; androidBridge?: unknown; Capacitor?: unknown };
const g = globalThis as G;

async function channelWith(setup: () => void): Promise<string> {
  vi.resetModules();
  setup();
  return (await import('./channel')).detectChannel();
}

describe('detectChannel', () => {
  afterEach(() => {
    delete g.webkit;
    delete g.androidBridge;
    delete g.Capacitor;
  });

  it('iOS (WKWebView) dùng kênh web: iOS cấm tự tải bản cài', async () => {
    expect(
      await channelWith(() => {
        g.webkit = { messageHandlers: { bridge: {} } };
        g.Capacitor = { isPluginAvailable: () => true };
      })
    ).toBe('web');
  });

  it('Android có plugin ApkUpdater dùng kênh apk', async () => {
    expect(
      await channelWith(() => {
        g.androidBridge = {};
        g.Capacitor = { isPluginAvailable: (n: string) => n === 'ApkUpdater' };
      })
    ).toBe('apk');
  });

  it('Android không có ApkUpdater dùng kênh play', async () => {
    expect(
      await channelWith(() => {
        g.androidBridge = {};
        g.Capacitor = { isPluginAvailable: () => false };
      })
    ).toBe('play');
  });
});
