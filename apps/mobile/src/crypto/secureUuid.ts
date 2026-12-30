import { NativeModules } from 'react-native';

type CryptoLike = {
  randomUUID?: () => string;
  getRandomValues?: (bytes: Uint8Array) => Uint8Array;
};

type SecureStorageNative = {
  randomUuid?: () => string;
};

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function formatUuidV4(bytes: Uint8Array): string {
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Generates an RFC 4122 v4 UUID using only a cryptographically secure RNG:
 * 1) `globalThis.crypto.randomUUID()` when available (Node/Jest/modern runtimes)
 * 2) `globalThis.crypto.getRandomValues()` when available (Web Crypto / polyfill)
 * 3) `NativeModules.CuTitSecureStorage.randomUuid()` (Android SecureRandom / iOS NSUUID)
 * Throws if no CSPRNG is available; never falls back to `Math.random()`.
 */
export function secureUuid(): string {
  const cryptoApi = (globalThis as typeof globalThis & { crypto?: CryptoLike }).crypto;
  if (typeof cryptoApi?.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  if (typeof cryptoApi?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoApi.getRandomValues(bytes);
    return formatUuidV4(bytes);
  }
  const native = NativeModules?.CuTitSecureStorage as SecureStorageNative | undefined;
  if (typeof native?.randomUuid === 'function') {
    const id = native.randomUuid();
    if (typeof id === 'string' && UUID_V4_RE.test(id)) {
      return id.toLowerCase();
    }
  }
  throw new Error('Secure random UUID generator is unavailable');
}
