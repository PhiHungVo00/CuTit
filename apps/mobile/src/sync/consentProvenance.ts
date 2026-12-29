import type { SyncEvent } from '@vietlearning/contracts/api';

export const CONSENT_VERSIONS = { voice: '4', camera: '2', live: '1', liveVideo: '1' } as const;
export const CONSENT_FIELDS = {
  voice: 'voiceConsent', camera: 'cameraConsent', live: 'liveConsent', liveVideo: 'liveVideoConsent',
} as const;
export type ConsentKey = keyof typeof CONSENT_VERSIONS;
export const CONSENT_KEYS = Object.keys(CONSENT_VERSIONS) as ConsentKey[];
export type ConsentEvent = Extract<SyncEvent, { type: 'consent.grant' | 'consent.revoke' }>;
export type ConsentChange = { key: ConsentKey; allowed: boolean };

/** Only the actual user-choice callback may produce this owner-bound wire event. */
export type ConsentIntent = { ownerId: string; event: ConsentEvent };
export type PreparedConsent = { intents: ConsentIntent[]; isCurrent: () => Promise<boolean>; persistWithdrawal?: () => Promise<boolean> };
export type ConsentAuthority = (changes: ConsentChange[], at: string, commitIf?: () => boolean) => Promise<PreparedConsent | null>;

export function consentChanges(patch: Partial<Record<(typeof CONSENT_FIELDS)[ConsentKey], boolean>>): ConsentChange[] {
  return CONSENT_KEYS.flatMap(key => typeof patch[CONSENT_FIELDS[key]] === 'boolean'
    ? [{ key, allowed: patch[CONSENT_FIELDS[key]]! }] : []);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function readConsentIntent(raw: unknown): ConsentIntent | null {
  if (!raw || typeof raw !== 'object') return null;
  const { ownerId, event } = raw as Partial<ConsentIntent>;
  if (typeof ownerId !== 'string' || !ownerId || !event || !CONSENT_KEYS.includes(event.key as ConsentKey)
    || typeof event.clientEventId !== 'string' || !UUID.test(event.clientEventId) || typeof event.at !== 'string'
    || !Number.isFinite(Date.parse(event.at)) || new Date(event.at).toISOString() !== event.at) return null;
  const key = event.key as ConsentKey;
  if (event.type !== 'consent.revoke' && (event.type !== 'consent.grant' || event.version !== CONSENT_VERSIONS[key])) return null;
  return { ownerId, event };
}

export function sameConsentEvent(a: ConsentEvent, b: ConsentEvent): boolean {
  return a.clientEventId === b.clientEventId && a.type === b.type && a.key === b.key && a.at === b.at &&
    (a.type === 'consent.revoke' || b.type === 'consent.grant' && a.version === b.version);
}
