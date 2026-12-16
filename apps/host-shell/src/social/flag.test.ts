import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it.each([true, false])('cờ chat tường minh thắng mặc định (PROD=%s)', async (prod) => {
  vi.stubEnv('PROD', prod);
  for (const [value, enabled] of [[undefined, !prod], ['true', true], ['false', false], ['0', false], ['1', false], ['', false]] as const) {
    vi.stubEnv('VITE_CHAT_ENABLED', value);
    vi.resetModules();
    expect((await import('./flag')).SOCIAL_ENTRY_ENABLED, String(value)).toBe(enabled);
  }
});
