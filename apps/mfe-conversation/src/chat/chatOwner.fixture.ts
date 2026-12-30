import { beforeEach, afterEach } from 'vitest';
import { AUTH_STORAGE_KEY } from '@vietlearning/api-client/session';

// Synthetic durable identity for tests that inject the transport themselves.
// The actual owner-scope reads the same normal browser storage key.
beforeEach(() => {
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({
    userId: 'qa-web-chat-owner', kind: 'account', refreshToken: 'synthetic-test-refresh', recoveryCode: null
  }));
});
afterEach(() => localStorage.removeItem(AUTH_STORAGE_KEY));
