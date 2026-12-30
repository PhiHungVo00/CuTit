import { migratingSessionStorage } from '../src/auth/storage';
import { gatewayUrl, isRemoteAudioUrl } from '../src/networkUrls';
import { websocketUrl } from '../src/call/liveProtocol';

jest.mock('@react-native-async-storage/async-storage', () => ({}));
jest.mock('react-native', () => ({ NativeModules: {} }));

function memory(value: string | null = null) {
  return {
    get: jest.fn(async (_key: string) => value),
    set: jest.fn(async (_key: string, data: string) => { value = data; }),
    remove: jest.fn(async (_key: string) => { value = null; }),
  };
}

test('migrates an old session once across concurrent readers', async () => {
  const legacy = memory('old session');
  const secure = memory();
  const storage = migratingSessionStorage(secure, legacy);
  await expect(Promise.all([storage.get('session'), storage.get('session')]))
    .resolves.toEqual(['old session', 'old session']);
  expect(secure.set).toHaveBeenCalledTimes(1);
  expect(await legacy.get('session')).toBeNull();
});

test('keeps the legacy session when encrypted storage fails, and retries on next read', async () => {
  const legacy = memory('old session');
  const secure = memory();
  secure.set.mockRejectedValueOnce(new Error('keystore unavailable'));
  const storage = migratingSessionStorage(secure, legacy);
  await expect(storage.get('session')).rejects.toThrow('keystore unavailable');
  expect(legacy.remove).not.toHaveBeenCalled();
  await expect(storage.get('session')).resolves.toBe('old session');
});

test('logout also deletes a stale legacy session left by interrupted migration', async () => {
  const legacy = memory('old session');
  const secure = memory('new session');
  const storage = migratingSessionStorage(secure, legacy);
  await storage.remove('session');
  await expect(storage.get('session')).resolves.toBeNull();
});

test('logout still removes secure session when legacy storage removal fails', async () => {
  const legacy = memory('old session');
  const secure = memory('new session');
  legacy.remove.mockRejectedValueOnce(new Error('disk error'));
  const storage = migratingSessionStorage(secure, legacy);
  await expect(storage.remove('session')).rejects.toThrow('disk error');
  expect(secure.remove).toHaveBeenCalledWith('session');
  await expect(secure.get('session')).resolves.toBeNull();
});

test('rejects release cleartext and accepts a configured debug emulator Gateway', () => {
  expect(() => gatewayUrl('http://10.0.2.2:4030', false)).toThrow('HTTPS');
  expect(() => gatewayUrl('', false)).toThrow('GATEWAY_URL');
  expect(() => gatewayUrl('https://name:password@example.test', false)).toThrow();
  expect(() => gatewayUrl('https://example.test:99999', false)).toThrow();
  expect(() => gatewayUrl('https://example.test:0', false)).toThrow();
  expect(() => gatewayUrl('https://..example.test', false)).toThrow();
  expect(() => gatewayUrl('https://example.test\u0000', false)).toThrow();
  expect(() => gatewayUrl('https://example.test\\evil', false)).toThrow();
  expect(gatewayUrl('http://10.0.2.2:4030/', true)).toBe('http://10.0.2.2:4030');
  expect(gatewayUrl('http://localhost:4030', true)).toBe('http://localhost:4030');
  expect(gatewayUrl('https://[::1]:443/api/', false)).toBe('https://[::1]:443/api');
  expect(gatewayUrl('https://example.test/base/', false)).toBe('https://example.test/base');
});

test('blocks local media and only sends a Live credential over WSS', () => {
  expect(isRemoteAudioUrl('file:///private.wav', true)).toBe(false);
  expect(isRemoteAudioUrl('content://private/audio', true)).toBe(false);
  expect(isRemoteAudioUrl('http://example.test/audio', false)).toBe(false);
  expect(isRemoteAudioUrl('https://example.test:70000/audio', false)).toBe(false);
  expect(isRemoteAudioUrl('https://example.test/audio\r\nX-Inject: 1', false)).toBe(false);
  expect(isRemoteAudioUrl('https://example.test/audio?version=1', false)).toBe(true);
  expect(() => websocketUrl('ws://example.test/live', 'test')).toThrow();
  expect(websocketUrl('wss://example.test/live?version=1', 'test value'))
    .toBe('wss://example.test/live?version=1&access_token=test%20value');
});
