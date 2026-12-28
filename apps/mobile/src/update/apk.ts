import { NativeModules, Platform } from 'react-native';
import type { RnAppVersionResponse } from './schema';

const PRODUCTION_PACKAGE = 'vn.edu.uit.becutit';
const DOWNLOAD_PAGE = 'https://becutit.me/tai-apk';
// GatewayAppVersionQuerySchema caps the app build at exactly 2 billion.
const MAX_BUILD = 2_000_000_000;
const MAX_BYTES = 200_000_000;

export interface ApkDeviceInfo {
  packageName: string;
  releaseProfile: string;
  build: number;
  version: string;
  debugBuild: boolean;
  supported: boolean;
}
export interface ApkReceipt {
  requestId: string;
  url: string;
  sha256: string;
  sizeBytes: number;
  build: number;
  version: string;
}
export interface ApkStatus {
  status: 'idle' | 'downloading' | 'metered' | 'verified' | 'failed' | 'cancelled' | 'launched';
  downloadedBytes: number;
  totalBytes: number;
  ticket?: string;
  code?: string;
}
export interface ApkDriver {
  getDeviceInfo(): Promise<ApkDeviceInfo>;
  getStatus(requestId: string): Promise<ApkStatus>;
  startDownload(receipt: ApkReceipt, allowMetered: boolean): Promise<ApkStatus>;
  cancel(requestId: string): Promise<ApkStatus>;
  canInstall(): Promise<boolean>;
  openInstallSettings(): Promise<void>;
  confirmInstall(input: { ticket: string; requestId: string; sha256: string; build: number }): Promise<ApkStatus>;
}

/** No bridge is not an emulator, fallback download, or simulated installation. */
export function getNativeApkDriver(): ApkDriver | null {
  if (Platform.OS !== 'android') return null;
  const native = NativeModules?.RnApkUpdate as ApkDriver | undefined;
  return native && (['getDeviceInfo', 'getStatus', 'startDownload', 'cancel', 'canInstall', 'openInstallSettings', 'confirmInstall'] as const)
    .every(key => typeof native[key] === 'function') ? native : null;
}

export function isProductionDevice(info: ApkDeviceInfo, build: number): boolean {
  return info?.supported === true && info.releaseProfile === 'production' && info.packageName === PRODUCTION_PACKAGE &&
    info.debugBuild === false && Number.isSafeInteger(build) && build > 0 && build <= MAX_BUILD && info.build === build;
}

/** Same public deployment contract as release-plan.mjs. Legacy APKs, redirects supplied by
 * the manifest, query strings, noncanonical versions and third-party hosts are not receipts.
 * The native bridge independently validates the installed and downloaded package and signer,
 * the exact bytes/hash, network policy and OS installer permission before use. */
export function makeApkReceipt(r: RnAppVersionResponse, installedBuild: number, requestId: string): ApkReceipt | null {
  const file = r.apkFile;
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.exec(r.latestVersion);
  if (!file || r.channel !== 'rn' || !match || !Number.isSafeInteger(installedBuild) || installedBuild <= 0 ||
    !Number.isSafeInteger(r.minBuild) || r.minBuild < 0 || r.minBuild > r.latestBuild ||
    r.status !== (installedBuild < r.minBuild ? 'update_required' : 'update_available') ||
    !Number.isSafeInteger(r.latestBuild) || r.latestBuild <= installedBuild || r.latestBuild > MAX_BUILD ||
    r.latestBuild !== Number(match[1]) * 1_000_000 + Number(match[2]) * 1000 + Number(match[3]) ||
    !/^[a-f0-9]{64}$/.test(file.sha256) || !Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 1 || file.sizeBytes > MAX_BYTES ||
    file.url !== `https://github.com/PhiHungVo00/CuTit/releases/download/rn-v${r.latestVersion}/becutit-rn-${r.latestVersion}.apk`) return null;
  return { requestId, url: file.url, sha256: file.sha256, sizeBytes: file.sizeBytes, build: r.latestBuild, version: r.latestVersion };
}

export function matchesApkReceipt(r: RnAppVersionResponse, installedBuild: number, receipt: ApkReceipt): boolean {
  const current = makeApkReceipt(r, installedBuild, receipt.requestId);
  return !!current && current.url === receipt.url && current.sha256 === receipt.sha256 && current.sizeBytes === receipt.sizeBytes &&
    current.version === receipt.version && current.build === receipt.build;
}

/** Paired release metadata deliberately has null apkFile. Only the project's existing
 * landing page is a permitted explicit browser fallback; never open a manifest APK URL. */
export function apkLandingPage(r: RnAppVersionResponse): string | null {
  return r.channel === 'rn' && r.downloadUrl === DOWNLOAD_PAGE ? DOWNLOAD_PAGE : null;
}

/** Never turn a malformed/native-incomplete report into 100% or a verified ticket. */
export function validApkStatus(s: ApkStatus, receipt: ApkReceipt): boolean {
  if (!s || !Number.isSafeInteger(s.downloadedBytes) || !Number.isSafeInteger(s.totalBytes) ||
    s.downloadedBytes < 0 || s.totalBytes < 0 || s.downloadedBytes > s.totalBytes || s.totalBytes > receipt.sizeBytes) return false;
  switch (s.status) {
    case 'downloading': return s.totalBytes === receipt.sizeBytes;
    case 'verified': return s.totalBytes === receipt.sizeBytes && s.downloadedBytes === receipt.sizeBytes &&
      typeof s.ticket === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(s.ticket);
    case 'idle': case 'metered': case 'failed': case 'cancelled': case 'launched': return true;
    default: return false;
  }
}
