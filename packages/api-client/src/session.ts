/**
 * Phiên người dùng phía client (import lười: `@vietlearning/api-client/session`).
 * Giữ đúng danh sách export gốc cho web; logic xóa xác nhận của app React Native
 * nằm ở `@vietlearning/api-client/session-native`.
 */
export {
  AUTH_STORAGE_KEY,
  createAuthSession,
  fetchEmailResetAvailable,
  fetchPasswordRegistrationOpen,
  getAuthSession,
  resetAuthSessionForTest,
  setGoogleIdTokenProvider
} from './session/core.js';
export type { AuthSession, SessionOptions, SignInResult, UserChange, UserChangeReason } from './session/types.js';
