import { NativeModules, Platform } from 'react-native';
import { APP_CHANNEL } from './schema';

export { APP_CHANNEL };

const nativeConfig = () =>
  NativeModules?.CuTitSecureStorage as
    | { versionCode?: unknown; versionName?: unknown; debugBuild?: unknown }
    | undefined;

/** Build thật từ Android BuildConfig hoặc iOS CFBundleVersion. */
export function getNativeAppBuild(): number {
  const code = Number(nativeConfig()?.versionCode);
  return Number.isSafeInteger(code) && code > 0 ? code : 0;
}

/** Kênh cập nhật RN hiện chỉ phục vụ Android. Không áp điều kiện cập nhật APK lên iOS. */
export function getAppBuild(): number {
  return Platform?.OS === 'ios' ? 0 : getNativeAppBuild();
}

/** Phiên bản hiển thị từ Android BuildConfig hoặc iOS CFBundleShortVersionString. */
export function getAppVersion(): string {
  const name = nativeConfig()?.versionName;
  return typeof name === 'string' && name.trim().length > 0 ? name.trim() : '0.0.0';
}
