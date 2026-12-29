import { GatewayRequestError, request } from '@vietlearning/api-client';
import { SyncResponseSchema } from '@vietlearning/contracts/api/account';
import { session, type AuthUser } from '../auth/session';
import { getDeviceSettings, readDeviceSettings, subscribeDeviceSettingsChanges } from '../more/deviceSettings';

type Owner = Pick<AuthUser, 'userId' | 'kind'>;
export type VoiceAccess = { readonly owner: Owner; readonly revision: number };
const VERSION = '4';
let revision = 0;
let lastGuest: string | undefined;
let watching = false;
const listeners = new Set<() => void>();
export const voiceOwnerMatches = (a: Owner | null | undefined, b: Owner) =>
  !!a && a.userId === b.userId && a.kind === b.kind;

function invalidate() {
  revision++;
  for (const listener of listeners) listener();
}
function watch() {
  if (watching) return;
  watching = true;
  let allowed = getDeviceSettings().voiceConsent;
  session.onUserChange(event => {
    lastGuest = event.reason === 'guest' ? event.userId ?? undefined : undefined;
    invalidate();
  });
  subscribeDeviceSettingsChanges(() => {
    const now = getDeviceSettings().voiceConsent;
    if (allowed && !now) invalidate();
    allowed = now;
  });
}
export function onVoiceInvalidated(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function voiceIdentityCurrent(access: VoiceAccess | undefined, signal?: AbortSignal): access is VoiceAccess {
  return !!access && access.revision === revision && !signal?.aborted && !session.blockedReason();
}
export function voiceCurrent(access: VoiceAccess | undefined, signal?: AbortSignal): access is VoiceAccess {
  return voiceIdentityCurrent(access, signal) && getDeviceSettings().voiceConsent;
}

/** Bind before asking permission. A genuinely new guest is allowed only by the
 * existing explicit sync action, never by falling through to another identity. */
export async function beginVoiceAccess(signal?: AbortSignal): Promise<VoiceAccess | undefined> {
  watch();
  let started = revision;
  try {
    await readDeviceSettings();
    if (signal?.aborted || revision !== started || session.blockedReason()) return;
    let owner = await session.info();
    if (signal?.aborted || revision !== started || session.blockedReason()) return;
    if (!owner) {
      const { syncNow } = require('../sync/syncEngine') as typeof import('../sync/syncEngine');
      if (!(await syncNow()) || signal?.aborted || revision !== started + 1 || session.blockedReason()) return;
      owner = await session.info();
      if (!owner || owner.kind !== 'guest' || owner.userId !== lastGuest || revision !== started + 1) return;
      started = revision;
    }
    const access = { owner, revision: started };
    if (voiceIdentityCurrent(access, signal)) return access;
  } catch { /* No confirmed owner: do not invoke the microphone. */ }
}

export function voiceDenied() {
  return new GatewayRequestError('invalid-request', 'Voice consent required', 403, 'voice_consent_required');
}
export async function voiceToken(access: VoiceAccess, signal?: AbortSignal, rejected?: string): Promise<string> {
  if (!voiceCurrent(access, signal)) throw voiceDenied();
  const token = await session.getUserToken(access.owner, rejected);
  if (!voiceCurrent(access, signal)) throw voiceDenied();
  return token;
}

/** Existing explicit grant is flushed before asking the current server. Never
 * generate a consent event solely because a stale/missing ACK was detected. */
export async function flushVoiceGrant(access: VoiceAccess, signal?: AbortSignal): Promise<boolean> {
  if (!voiceCurrent(access, signal)) return false;
  const { flush } = require('../sync/syncEngine') as typeof import('../sync/syncEngine');
  if (!voiceCurrent(access, signal) || !(await flush({ pull: true }))) return false;
  return voiceCurrent(access, signal);
}

export async function confirmVoice(access: VoiceAccess, signal?: AbortSignal): Promise<boolean> {
  if (!voiceCurrent(access, signal)) return false;
  const response = await request('/v1/sync', {
    method: 'POST', body: { events: [] }, schema: SyncResponseSchema, signal,
    getToken: rejected => voiceToken(access, signal, rejected),
  });
  if (!voiceCurrent(access, signal)) return false;
  const owner = await session.info();
  if (!voiceCurrent(access, signal)) return false;
  if (!voiceOwnerMatches(owner, access.owner) || response.snapshot.userId !== access.owner.userId ||
      !response.snapshot.consents.some(grant => grant.key === 'voice' && grant.version === VERSION)) {
    invalidate();
    return false;
  }
  return true;
}

/** Server rejected a recording after the last ACK (e.g. another device revoked). */
export function rejectVoice(access: VoiceAccess | undefined) {
  if (voiceIdentityCurrent(access)) invalidate();
}
