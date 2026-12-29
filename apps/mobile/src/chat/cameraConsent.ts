import { GatewayRequestError, request } from '@vietlearning/api-client';
import { SyncResponseSchema } from '@vietlearning/contracts/api/account';
import { session, type AuthUser } from '../auth/session';
import { getDeviceSettings, readDeviceSettings, subscribeDeviceSettingsChanges } from '../more/deviceSettings';

type Owner = Pick<AuthUser, 'userId' | 'kind'>;
export type CameraAccess = { readonly owner: Owner; readonly revision: number };
const VERSION = '2';
let revision = 0;
let lastGuest: string | undefined;
let watching = false;
const listeners = new Set<() => void>();
export const cameraOwnerMatches = (a: Owner | null | undefined, b: Owner) =>
  !!a && a.userId === b.userId && a.kind === b.kind;

function invalidate() {
  revision++;
  for (const listener of listeners) listener();
}
function watch() {
  if (watching) return;
  watching = true;
  let allowed = getDeviceSettings().cameraConsent;
  session.onUserChange(event => {
    lastGuest = event.reason === 'guest' ? event.userId ?? undefined : undefined;
    invalidate();
  });
  subscribeDeviceSettingsChanges(() => {
    const now = getDeviceSettings().cameraConsent;
    if (allowed && !now) invalidate();
    allowed = now;
  });
}
export function onCameraInvalidated(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function cameraIdentityCurrent(access: CameraAccess | undefined, signal?: AbortSignal): access is CameraAccess {
  return !!access && access.revision === revision && !signal?.aborted && !session.blockedReason();
}
export function cameraCurrent(access: CameraAccess | undefined, signal?: AbortSignal): access is CameraAccess {
  return cameraIdentityCurrent(access, signal) && getDeviceSettings().cameraConsent;
}

/** Bind before asking permission. A genuinely new guest is allowed only by the
 * existing explicit sync action, never by falling through to another identity. */
export async function beginCameraAccess(signal?: AbortSignal): Promise<CameraAccess | undefined> {
  watch();
  let started = revision;
  try {
    await readDeviceSettings();
    if (signal?.aborted || revision !== started || session.blockedReason()) return;
    let owner = await session.info();
    if (signal?.aborted || revision !== started || session.blockedReason()) return;
    if (!owner) {
      const { syncNow } = await import('../sync/syncEngine');
      if (!(await syncNow()) || signal?.aborted || revision !== started + 1 || session.blockedReason()) return;
      owner = await session.info();
      if (!owner || owner.kind !== 'guest' || owner.userId !== lastGuest || revision !== started + 1) return;
      started = revision;
    }
    const access = { owner, revision: started };
    if (cameraIdentityCurrent(access, signal)) return access;
  } catch { /* No confirmed owner: do not invoke the camera. */ }
}

export function cameraDenied() {
  return new GatewayRequestError('invalid-request', 'Camera consent required', 403, 'camera_consent_required');
}
export async function cameraToken(access: CameraAccess, signal?: AbortSignal, rejected?: string): Promise<string> {
  if (!cameraCurrent(access, signal)) throw cameraDenied();
  const token = await session.getUserToken(access.owner, rejected);
  if (!cameraCurrent(access, signal)) throw cameraDenied();
  return token;
}

/** Existing explicit grant is flushed before asking the current server. Never
 * generate a consent event solely because a stale/missing ACK was detected. */
export async function flushCameraGrant(access: CameraAccess, signal?: AbortSignal): Promise<boolean> {
  if (!cameraCurrent(access, signal)) return false;
  const { flush } = await import('../sync/syncEngine');
  if (!cameraCurrent(access, signal) || !(await flush({ pull: true }))) return false;
  return cameraCurrent(access, signal);
}

export async function confirmCamera(access: CameraAccess, signal?: AbortSignal): Promise<boolean> {
  if (!cameraCurrent(access, signal)) return false;
  const response = await request('/v1/sync', {
    method: 'POST', body: { events: [] }, schema: SyncResponseSchema, signal,
    getToken: rejected => cameraToken(access, signal, rejected),
  });
  if (!cameraCurrent(access, signal)) return false;
  const owner = await session.info();
  if (!cameraCurrent(access, signal)) return false;
  if (!cameraOwnerMatches(owner, access.owner) || response.snapshot.userId !== access.owner.userId ||
      !response.snapshot.consents.some(grant => grant.key === 'camera' && grant.version === VERSION)) {
    invalidate();
    return false;
  }
  return true;
}

/** Server rejected an image after the last ACK (e.g. another device revoked). */
export function rejectCamera(access: CameraAccess | undefined) {
  if (cameraIdentityCurrent(access)) invalidate();
}
