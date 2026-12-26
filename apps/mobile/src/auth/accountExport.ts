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

async function downloadAndShare(): Promise<boolean> {
  const owner = await session.info();
  if (!owner) return false;
  if (!native) throw new Error('account-export-unavailable');

  if (clearing) return false;
  const base = gatewayBaseUrl();
  const token = await session.getUserToken(owner);
  try {
    let result = await native.download(base, token);
    if (result.status === 401 && !clearing) {
      const refreshed = await session.getUserToken(owner, token);
      result = await native.download(base, refreshed);
    }
    if (result.status !== 200 || !result.id) {
      throw new GatewayRequestError(kindForStatus(result.status), 'Account export failed', result.status);
    }

    const current = await session.info();
    if (clearing) return false;
    if (current?.userId !== owner.userId || current.kind !== owner.kind) {
      await native.clear(false);
      return false;
    }
    await native.share(result.id);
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
  clearing ??= (async () => {
    await activeDownload?.catch(() => undefined);
    await native?.clear(includeLocalMedia);
  })().finally(() => { clearing = undefined; });
  return clearing;
}
