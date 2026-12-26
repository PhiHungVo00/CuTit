import { NativeModules } from 'react-native';

const config = NativeModules.CuTitSecureStorage as
  | { gatewayUrl: string; debugBuild: boolean }
  | undefined;

// Android đóng gói bundle production ngay cả với APK debug.
export const debugNetwork = config?.debugBuild ?? __DEV__;

function hasNetworkHost(url: string, schemes: string): boolean {
  return new RegExp('^(?:' + schemes + ')://(?:\\[[a-f0-9:]+\\]|[a-z0-9.-]+)(?::[0-9]+)?(?:[/?#]|$)', 'i').test(url)
    && !/[\s\\]/.test(url);
}

export function gatewayUrl(value = config?.gatewayUrl, debug = debugNetwork): string {
  const url = value?.trim() ?? '';
  if (!hasNetworkHost(url, debug ? 'https?' : 'https') || /[?#]/.test(url)) {
    throw new Error('Configure GATEWAY_URL for this build (HTTPS required for release).');
  }
  return url.replace(/\/+$/, '');
}

export function isRemoteAudioUrl(url: string, debug = debugNetwork): boolean {
  return hasNetworkHost(url, debug ? 'https?' : 'https');
}

export function isLiveSocketUrl(url: string): boolean {
  return hasNetworkHost(url, 'wss') && !url.includes('#');
}
