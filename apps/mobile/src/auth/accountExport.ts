import { GatewayRequestError, gatewayBaseUrl, kindForStatus } from '@vietlearning/api-client';
import { NativeModules } from 'react-native';
import { session } from './session';

type ExportResult = { status: number; id?: string };
type AccountExport = {
  download(base: string, token: string): Promise<ExportResult>;
  share(id: string): Promise<void>;
  clear(includeLocalMedia: boolean): Promise<void>;
};

const native = NativeModules.CuTitAccountExport as AccountExport | undefined;
let activeDownload: Promise<boolean> | undefined;
let clearing: Promise<void> | undefined;
let clearingMedia = false;

async function sameSession(owner: { userId: string; kind: string }): Promise<boolean> {
  const current = await session.info();
  return current?.userId === owner.userId && current.kind === owner.kind;
}

async function downloadAndShare(): Promise<boolean> {
  const owner = await session.info();
  if (!owner) return false;
  if (!native) throw new Error('account-export-unavailable');

  if (clearing) return false;
  const base = gatewayBaseUrl();
  const token = await session.getUserToken(owner);
  if (clearing || !(await sameSession(owner))) return false;
  try {
    let result = await native.download(base, token);
    if (result.status === 401) {
      if (clearing || !(await sameSession(owner))) return false;
      const refreshed = await session.getUserToken(owner, token);
      if (clearing || !(await sameSession(owner))) return false;
      result = await native.download(base, refreshed);
    }
    if (result.status !== 200 || !result.id) {
      throw new GatewayRequestError(kindForStatus(result.status), 'Account export failed', result.status);
    }

    if (clearing) return false;
    if (!(await sameSession(owner))) {
      await native.clear(false);
      return false;
    }
    try {
      await native.share(result.id);
    } catch (shareError) {
      await native.clear(false).catch(() => undefined);
      throw shareError;
    }
    return true;
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'E_EXPORT_NETWORK') {
      throw new GatewayRequestError('offline', 'Account export download failed');
    }
    throw error;
  }
}

export function shareAccountExport(): Promise<boolean> {
  if (clearing) return Promise.resolve(false);
  activeDownload ??= downloadAndShare().finally(() => { activeDownload = undefined; });
  return activeDownload;
}

export function clearAccountExports(includeLocalMedia = true): Promise<void> {
  if (clearing) {
    if (!includeLocalMedia || clearingMedia) return clearing;
    clearingMedia = true;
    const prev = clearing;
    let next!: Promise<void>;
    next = prev.catch(() => undefined).then(async () => {
      await activeDownload?.catch(() => undefined);
      await native?.clear(true);
    }).finally(() => {
      if (clearing === next) {
        clearing = undefined;
        clearingMedia = false;
      }
    });
    clearing = next;
    return next;
  }
  clearingMedia = includeLocalMedia;
  let next!: Promise<void>;
  next = (async () => {
    await activeDownload?.catch(() => undefined);
    await native?.clear(includeLocalMedia);
  })().finally(() => {
    if (clearing === next) {
      clearing = undefined;
      clearingMedia = false;
    }
  });
  clearing = next;
  return next;
}
