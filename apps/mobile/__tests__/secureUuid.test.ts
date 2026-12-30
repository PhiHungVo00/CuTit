import { NativeModules } from 'react-native';
import { secureUuid } from '../src/crypto/secureUuid';

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('secureUuid', () => {
  const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  const native = NativeModules as Record<string, { randomUuid?: () => string } | undefined>;
  const originalStorage = native.CuTitSecureStorage;

  const setCrypto = (value: unknown) => {
    Object.defineProperty(globalThis, 'crypto', {
      value,
      configurable: true,
      writable: true,
    });
  };

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalCrypto) {
      Object.defineProperty(globalThis, 'crypto', originalCrypto);
    } else {
      delete (globalThis as { crypto?: unknown }).crypto;
    }
    if (originalStorage === undefined) {
      delete native.CuTitSecureStorage;
    } else {
      native.CuTitSecureStorage = originalStorage;
    }
  });

  it('uses crypto.randomUUID when available without calling Math.random', () => {
    const mathRandom = jest.spyOn(Math, 'random');
    const fixed = '12345678-1234-4abc-9def-0123456789ab';
    setCrypto({ randomUUID: jest.fn(() => fixed) });

    expect(secureUuid()).toBe(fixed);
    expect(mathRandom).not.toHaveBeenCalled();
  });

  it('formats a v4 UUID from crypto.getRandomValues when randomUUID is absent', () => {
    const mathRandom = jest.spyOn(Math, 'random');
    const getRandomValues = jest.fn((bytes: Uint8Array) => {
      for (let i = 0; i < bytes.length; i += 1) {
        bytes[i] = 0xff;
      }
      return bytes;
    });
    setCrypto({ getRandomValues });

    const id = secureUuid();
    expect(getRandomValues).toHaveBeenCalledTimes(1);
    expect(id).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
    expect(id).toMatch(UUID_V4_RE);
    expect(mathRandom).not.toHaveBeenCalled();
  });

  it('uses native CuTitSecureStorage.randomUuid on Hermes when crypto is absent', () => {
    const mathRandom = jest.spyOn(Math, 'random');
    const expected = 'AAAAAAAA-BBBB-4CCC-9DDD-EEEEEEEEEEEE';
    setCrypto(undefined);
    native.CuTitSecureStorage = { randomUuid: jest.fn(() => expected) };

    const id = secureUuid();
    expect(id).toBe(expected.toLowerCase());
    expect(id).toMatch(UUID_V4_RE);
    expect(mathRandom).not.toHaveBeenCalled();
  });

  it('throws instead of falling back to Math.random when no CSPRNG exists', () => {
    const mathRandom = jest.spyOn(Math, 'random');
    setCrypto(undefined);
    native.CuTitSecureStorage = {};

    let caught: unknown;
    try {
      secureUuid();
    } catch (err) {
      caught = err;
    }
    expect(mathRandom).not.toHaveBeenCalled();
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe('Secure random UUID generator is unavailable');
  });

  it('rejects malformed native UUID output', () => {
    setCrypto(undefined);
    native.CuTitSecureStorage = { randomUuid: () => 'not-a-uuid' };

    expect(() => secureUuid()).toThrow('Secure random UUID generator is unavailable');
  });
});
