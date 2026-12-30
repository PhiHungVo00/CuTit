/** Singleton phiên người dùng dùng chung (tách riêng để `session.ts` không phải export `setAuthSession` vào chunk web). */
import type { AuthSession } from './types.js';

let singleton: AuthSession | null = null;

export function getOrCreateAuthSession(create: () => AuthSession): AuthSession {
  return (singleton ??= create());
}

/** @internal Thay singleton dùng chung (chỉ `@vietlearning/api-client/session-native` gọi). */
export function setAuthSession(s: AuthSession): void {
  singleton = s;
}

export function resetAuthSession(): void {
  singleton = null;
}
