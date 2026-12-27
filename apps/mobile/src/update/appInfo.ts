import { NativeModules } from 'react-native';
import { APP_CHANNEL } from './schema';

export { APP_CHANNEL };

const nativeConfig = () =>
  NativeModules?.CuTitSecureStorage as
    | { versionCode?: unknown; versionName?: unknown; debugBuild?: unknown }
    | undefined;

/** Build code thật từ Android BuildConfig.VERSION_CODE; <= 0 nghĩa là chưa có native module (dev/test). */
export function getAppBuild(): number {
  const code = Number(nativeConfig()?.versionCode);
  return Number.isSafeInteger(code) && code > 0 ? code : 0;
}

/** Phiên bản hiển thị thật từ Android BuildConfig.VERSION_NAME. */
export function getAppVersion(): string {
  const name = nativeConfig()?.versionName;
  return typeof name === 'string' && name.trim().length > 0 ? name.trim() : '0.0.0';
}
