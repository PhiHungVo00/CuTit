import { NativeModules } from 'react-native';

const config = NativeModules.CuTitSecureStorage as
  | { gatewayUrl: string; debugBuild: boolean }
  | undefined;

// Android đóng gói bundle production ngay cả với APK debug.
export const debugNetwork = config?.debugBuild ?? __DEV__;

const CONTROL_OR_SPACE_OR_SLASH = /[\u0000-\u001f\u007f\s\\]/;
const DOMAIN_OR_IPV4 = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i;
const IPV6_BRACKETED = /^\[[a-f0-9:]+\]$/i;

function hasNetworkHost(url: string, schemes: string): boolean {
  if (!url || CONTROL_OR_SPACE_OR_SLASH.test(url)) return false;
  const match = new RegExp(`^(?:${schemes})://([^/?#]+)(?:[/?#]|$)`, 'i').exec(url);
  if (!match) return false;
  const authority = match[1];
  if (authority.includes('@')) return false;
  let host = authority;
  let portText: string | undefined;
  if (authority.startsWith('[')) {
    const end = authority.indexOf(']');
    if (end < 0) return false;
    host = authority.slice(0, end + 1);
    const rest = authority.slice(end + 1);
    if (rest) {
      if (!rest.startsWith(':')) return false;
      portText = rest.slice(1);
    }
    if (!IPV6_BRACKETED.test(host)) return false;
  } else {
    const colon = authority.indexOf(':');
    if (colon >= 0) {
      if (authority.indexOf(':', colon + 1) >= 0) return false;
      host = authority.slice(0, colon);
      portText = authority.slice(colon + 1);
    }
    if (!DOMAIN_OR_IPV4.test(host)) return false;
  }
  if (portText !== undefined) {
    if (!/^[0-9]+$/.test(portText)) return false;
    const port = Number(portText);
    if (port < 1 || port > 65535) return false;
  }
  return true;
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
