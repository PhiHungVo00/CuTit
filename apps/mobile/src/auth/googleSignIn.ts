import { NativeModules, Platform } from 'react-native';

interface NativeGoogleSignInModule {
  webClientId?: string;
  isConfigured?(): Promise<boolean>;
  signIn(nonce: string): Promise<string>;
}

const getNative = (): NativeGoogleSignInModule | undefined => {
  if (Platform.OS !== 'android') return undefined;
  return NativeModules?.CuTitGoogleSignIn as NativeGoogleSignInModule | undefined;
};

/** Giống web: chỉ hiện nút Google khi bản build có cấu hình Web Client ID. */
export function isGoogleSignInAvailable(): boolean {
  const clientId = getNative()?.webClientId;
  return typeof clientId === 'string' && clientId.trim().length > 0;
}

/**
 * Gọi Android Credential Manager lấy Google ID token gắn nonce một lần từ Gateway.
 * Lỗi được chuẩn hóa mã (`cancelled` | `no_account` | `unavailable` | `failed`)
 * khớp `packages/api-client/src/session.ts` `setGoogleIdTokenProvider`.
 */
export async function requestGoogleIdToken(nonce: string): Promise<string> {
  const mod = getNative();
  if (!mod || !isGoogleSignInAvailable()) {
    throw Object.assign(new Error('Google sign-in is not configured'), { code: 'unavailable' });
  }
  try {
    return await mod.signIn(nonce);
  } catch (err) {
    const rawCode = (err as { code?: string } | null)?.code;
    const code =
      rawCode === 'cancelled'
        ? 'cancelled'
        : rawCode === 'no_account'
          ? 'no_account'
          : rawCode === 'unavailable' || rawCode === 'google_not_configured'
            ? 'unavailable'
            : 'failed';
    throw Object.assign(
      new Error(err instanceof Error ? err.message : 'Google sign-in failed'),
      { code },
    );
  }
}
