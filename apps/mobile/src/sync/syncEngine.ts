/**
 * Đồng bộ tiến độ local-first cho React Native — cùng hợp đồng `/v1/sync` và cùng luật bóng/hàng đợi
 * như `packages/state/src/sync.ts`.
 *
 * Bảo đảm không mất dữ liệu cục bộ:
 * - Ghi dữ liệu học xuống AsyncStorage, lưu UUID vào outbox bền (`cutit_rn_sync_v1`);
 *   khi đầy, giữ bóng chưa gửi để tiếp tục sau ACK, không loại UUID chưa xác nhận.
 * - Chỉ áp snapshot máy chủ khi outbox đã gửi xong (0 sự kiện chờ).
 * - Khi hợp nhất (`replace = false`), giữ mức XP đã biết lớn nhất và phần XP local chưa gửi,
 *   giây học lấy max theo ngày, bài học lấy điểm cao nhất, SRS/vượt unit/huy hiệu lấy hợp,
 *   lượt làm bài gộp theo bộ giá trị hợp đồng và số lần xuất hiện ở lịch sử được giữ.
 * - Khi dùng mã khôi phục (`pullAndReplace`), chỉ thay dữ liệu cục bộ sau khi `switchAccount()` thành công.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { Buffer } from 'buffer';
import { request } from '@vietlearning/api-client';
import {
  SyncResponseSchema,
  type ProgressSnapshot,
  type SyncEvent,
} from '@vietlearning/contracts/api';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import {
  getCachedSpeechPreferences,
  getSpeechPreferences,
  speechUpdateProof,
  setSpeechPreferences,
  subscribeSpeechPreferences,
  type Dialect,
} from '../audio/playSample';
import { clearAccountExports } from '../auth/accountExport';
import { markOwnerLearningCleanup } from '../auth/ownerDeletionCleanup';
import { clearLocalAccountData } from '../auth/localAccountData';
import { clearLocalChatHistory } from '../chat/historyStore';
import { session } from '../auth/session';
import { SyncEventSchema } from '@vietlearning/contracts/api/account';
import { socialOutboxStore } from '../friends/socialOutboxStore';
import { retainHandover, readRetainedHandover, validRetentionKey, type RetainedHandover } from './handoverQuarantine';
import {
  applySyncedLearningState,
  resetLearningState,
  subscribeLearningChanges,
  waitForLearningHydration,
  retryLearningSave,
  learningUpdateProof,
  settleOwnedFreezes,
  type LearningState,
  type LessonRecord,
  type SrsCard,
} from '../lesson/learningStore';
import {
  applySyncedDeviceSettings,
  getDeviceSettings,
  readDeviceSettings,
  deviceUpdateProof,
  getDurableConsentIntents, registerConsentAuthority, retireDurableConsentIntents, isConsentWithdrawalPending,
  subscribeDeviceSettingsChanges,
  type DeviceSettings,
} from '../more/deviceSettings';
import { CONSENT_KEYS, CONSENT_VERSIONS, sameConsentEvent, type ConsentEvent, type ConsentIntent, type ConsentKey, type ConsentAuthority } from './consentProvenance';
export { CONSENT_VERSIONS } from './consentProvenance';

const SYNC_STORAGE_KEY = 'cutit_rn_sync_v1';
const LEARNING_STORAGE_KEY = 'cutit_rn_learning_v1';
const DEVICE_STORAGE_KEY = 'cutit_rn_device_settings';
const BATCH = 200;
const OUTBOX_MAX = 5000;
const MAX_UNACKED_BATCH_ATTEMPTS = 3;
const TESTOUT = 'testout:';
const XP_EVENT_MAX = 1000;
const MAX_ATTEMPTS = 1000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const BADGE_RE = /^[\w.:-]{1,60}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T/;

const VALID_SKILLS = new Set([
  'pronunciation',
  'honorific',
  'drill',
  'sentence',
  'dialect',
  'vision',
  'conversation',
]);

type ValidSkill =
  | 'pronunciation'
  | 'honorific'
  | 'drill'
  | 'sentence'
  | 'dialect'
  | 'vision'
  | 'conversation';

/** Phiên bản nội dung hộp đồng ý khớp `packages/state/src/index.ts`. */
type ConsentState = Record<ConsentKey, boolean>;
type DailyGoal = DeviceSettings['dailyGoal'];
type SnapshotRequestState = { consents: ConsentState; dailyGoal: DailyGoal; freezeBalance: number; lessonCount: number };
type ConsentAcks = Partial<Record<ConsentKey, ConsentEvent>>;

// Chỉ dùng bằng chứng sự kiện thật do máy chủ xác nhận, không tạo lại UUID từ snapshot.
function knownConsentEvent(event: unknown, key: ConsentKey): event is ConsentEvent {
  const e = event as Partial<ConsentEvent> | null;
  return Boolean(e && e.key === key && typeof e.at === 'string' && typeof e.clientEventId === 'string' &&
    (e.type === 'consent.revoke' || (e.type === 'consent.grant' && typeof e.version === 'string')));
}
function consentLater(a: ConsentEvent, b: ConsentEvent): boolean {
  const x = Date.parse(a.at), y = Date.parse(b.at);
  // Không thể chứng minh thứ tự => thu hồi thắng, không dùng grant để tự bật quyền.
  if (!Number.isFinite(x) || !Number.isFinite(y) || x === y) {
    return a.type === 'consent.revoke' && b.type !== 'consent.revoke';
  }
  return x > y;
}
function validConsentAck(event: unknown, key: ConsentKey): event is ConsentEvent {
  return knownConsentEvent(event, key) && Number.isFinite(Date.parse(event.at)) &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(event.clientEventId) &&
    (event.type === 'consent.revoke' || event.version === CONSENT_VERSIONS[key]);
}
function readConsentAcks(value: unknown): ConsentAcks {
  const result: ConsentAcks = {};
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of CONSENT_KEYS) {
      const e = (value as Record<string, unknown>)[key];
      if (validConsentAck(e, key)) result[key] = e;
    }
  }
  return result;
}

interface ProfilePayload {
  onboarded: boolean;
  level: number;
  goal: string | null;
  nativeLang: string;
  dialect: Dialect;
}

interface PreferencesPayload {
  voiceId: string;
  speed: number;
  dialect: Dialect;
  correctionLevel: 'gentle' | 'strict' | 'off';
  persona: string;
  uiLanguage: 'vi' | 'en';
}

interface Shadow {
  profile: ProfilePayload;
  preferences: PreferencesPayload;
  srs: Record<string, string>;
  activity: Record<string, number>;
  consents: string[];
  attemptCursor: string | null;
  /** Multiplicity of attempts already queued or known by this owner in the retained history. */
  attemptCounts?: Record<string, number>;
}

interface ProgressShadow {
  xpByDay: Record<string, number>;
  lessons: Record<string, number>;
  testedOut: string[];
  badges: string[];
  /** Cờ ngày đã đồng bộ; không đánh dấu thêm từ tiến độ chỉ có trên máy. */
  frozenDays: string[];
  goalDays: string[];
  scalars: string;
}

interface Persisted {
  owner: string | null;
  /** Cài mới đã xác nhận kho học trống; không suy đoán dữ liệu cũ vô chủ. */
  freshUnowned?: boolean;
  /** Hash dữ liệu cuối đã thấy dưới chủ xác nhận; không lưu bản sao dữ liệu cá nhân. */
  ownerStateFingerprint?: string;
  /** Đã thấy phiên khác hoặc không xác nhận được chủ. Không tự nhận các chỉnh sửa sau đó. */
  ownerConflict?: boolean;
  outbox: SyncEvent[];
  failedEvents?: SyncEvent[];
  /** Sự kiện đồng ý gần nhất được xác nhận của chính chủ: phân biệt hàng lỗi cũ với thao tác thật mới. */
  consentAcks?: ConsentAcks;
  batchUnacked?: {
    key: string;
    count: number;
  };
  shadow: Shadow;
  progressShadow: ProgressShadow;
  lastSyncAt: string | null;
  replacePending?: boolean;
  signOut?: { userId: string; everywhere: boolean };
  /** Loại của chủ lần xác nhận gần nhất: dữ liệu của KHÁCH mới được mang sang tài khoản. */
  ownerKind?: 'guest' | 'account';
  /** Máy chủ đã gộp khách này vào một tài khoản ở máy khác: dữ liệu đã nằm trên tài khoản, đừng cộng lần hai. */
  guestMerged?: boolean;
  /** Người học đã chọn mang dữ liệu của khách sang phiên kế tiếp. Lưu TRƯỚC khi đăng nhập để tắt app giữa chừng vẫn làm nốt. */
  handover?: Handover;
  /** Đang mang dữ liệu khách sang: số bài đã học lấy số lớn hơn, không ghi đè số của tài khoản. */
  mergeCounts?: boolean;
}

/**
 * upload: tải lại toàn bộ dữ liệu máy lên chủ mới; replace: bỏ, dùng dữ liệu của tài khoản;
 * synced: dữ liệu đã được gộp trên máy chủ, chỉ gửi nốt hàng đợi với đúng mã cũ.
 */
interface Handover {
  how: 'upload' | 'replace' | 'synced' | 'quarantine';
  /** Exact immutable archive pointer written and verified before credential change. */
  retained?: string;
  /** Tài khoản đã đăng nhập cho lựa chọn này. Phiên khác thì luôn 'upload' để không mất dữ liệu trên máy. */
  to?: string;
}

export interface SyncStatus {
  pending: number;
  failed: number;
  lastSyncAt: string | null;
  syncing: boolean;
  error: string | null;
  ready: boolean;
  signOutPending: boolean;
}

type NewSyncEvent =
  | Omit<Extract<SyncEvent, { type: 'profile.set' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'preferences.set' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'srs.upsert' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'attempt.add' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'activity.set' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'consent.grant' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'consent.revoke' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'xp.add' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'lesson.progress' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'achievement.earn' }>, 'clientEventId' | 'at'>
  | Omit<Extract<SyncEvent, { type: 'progress.set' }>, 'clientEventId' | 'at'>;

function uuid(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: (b: Uint8Array) => Uint8Array } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const scoreOf = (best: number) => clamp(Math.round((Number.isFinite(best) ? best : 0) * 100), 0, 100);
const toSkill = (s: string): ValidSkill => (VALID_SKILLS.has(s) ? (s as ValidSkill) : 'drill');
const toIso = (s: string): string => {
  if (ISO_RE.test(s) && !Number.isNaN(Date.parse(s))) return new Date(s).toISOString();
  return new Date().toISOString();
};
const toDialect = (d?: string): Dialect =>
  d === 'central' || d === 'south' ? d : 'north';

function profileOf(learning: LearningState): ProfilePayload {
  const ob = learning.onboarding;
  return {
    onboarded: Boolean(ob),
    level: clamp(Math.round(ob?.level ?? 1), 1, 6),
    goal: ob?.goal ? ob.goal.slice(0, 40) : null,
    nativeLang: ob?.nativeLang && ob.nativeLang.length >= 2 ? ob.nativeLang.slice(0, 12) : 'en',
    dialect: toDialect(ob?.dialect),
  };
}

function preferencesOf(device: DeviceSettings): PreferencesPayload {
  const speech = getCachedSpeechPreferences();
  return {
    voiceId: speech.voiceId || 'vi-VN-Standard-A',
    speed: clamp(Number.isFinite(speech.speed) ? speech.speed : 1, 0.5, 2.0),
    dialect: toDialect(speech.dialect),
    correctionLevel: device.correctionLevel,
    persona: device.persona,
    uiLanguage: device.uiLanguage === 'en' ? 'en' : 'vi',
  };
}

function validDailyGoal(value: unknown): value is DailyGoal {
  return value === 5 || value === 10 || value === 15 || value === 20;
}
function dailyGoalOf(device: DeviceSettings): DailyGoal {
  return validDailyGoal(device.dailyGoal) ? device.dailyGoal : 10;
}
function shadowDailyGoal(): DailyGoal {
  try {
    const goal = (JSON.parse(rec.progressShadow.scalars) as unknown[])?.[2];
    return validDailyGoal(goal) ? goal : 10;
  } catch {
    return 10;
  }
}
function progressScalars(learning: LearningState, dailyGoal: DailyGoal): string {
  return JSON.stringify([learning.lessonsDone, learning.freezes, dailyGoal]);
}
function unionDays(local: string[], remote: string[]): string[] {
  return [...new Set([...local, ...remote])].sort();
}

function consentsOf(device: DeviceSettings): ConsentState {
  return {
    voice: device.voiceConsent === true,
    camera: device.cameraConsent === true,
    live: device.liveConsent === true,
    liveVideo: device.liveVideoConsent === true,
  };
}

function cardJson(c: SrsCard): string {
  return JSON.stringify([c.front, c.back, c.source, c.ease, c.intervalDays, c.repetitions, c.dueAt]);
}

function defaultProfile(): ProfilePayload {
  return { onboarded: false, level: 1, goal: null, nativeLang: 'en', dialect: 'north' };
}

function defaultPreferences(): PreferencesPayload {
  return {
    voiceId: 'vi-VN-Standard-A',
    speed: 1,
    dialect: 'north',
    correctionLevel: 'gentle',
    persona: 'be_cu_tit',
    uiLanguage: 'vi',
  };
}

function freshPersisted(): Persisted {
  return {
    owner: null,
    outbox: [],
    failedEvents: [],
    shadow: {
      profile: defaultProfile(),
      preferences: defaultPreferences(),
      srs: {},
      activity: {},
      consents: [],
      attemptCursor: null,
    },
    progressShadow: {
      xpByDay: {},
      lessons: {},
      testedOut: [],
      badges: [],
      frozenDays: [],
      goalDays: [],
      scalars: JSON.stringify([0, 0, 10]),
    },
    lastSyncAt: null,
  };
}

let rec: Persisted = freshPersisted();
let scanBackpressure = false;
let started = false;
let lifecycle = 0;
let loading: Promise<boolean> | undefined;
let storageError: string | null = null;
let ready = false;
let ownerRevision = 0;
type SyncOwner = { userId: string; kind: 'guest' | 'account'; revision: number };

function ownerError(): Error {
  return Object.assign(new Error('Sync owner changed or is unconfirmed'), { kind: 'sync-owner' });
}

function sameOwnerNow(scope: SyncOwner): boolean {
  return rec.owner === scope.userId && ownerRevision === scope.revision;
}

async function markOwnerConflict(): Promise<void> {
  if (rec.ownerConflict && storageError !== 'storage-write') return;
  rec.ownerConflict = true;
  if (!(await save())) throw Object.assign(new Error('Cannot save owner conflict'), { kind: 'storage-write' });
}

async function requireOwner(scope: SyncOwner, checkingConflict = false): Promise<void> {
  const user = await session.info();
  if (!sameOwnerNow(scope) || user?.userId !== scope.userId || user.kind !== scope.kind ||
      (rec.ownerConflict && !checkingConflict)) {
    if (rec.owner === scope.userId) await markOwnerConflict();
    throw ownerError();
  }
}

// Băm canonical (không log và không gửi mạng) gồm cả dữ liệu CHỈ-CỤC-BỘ.
// Dùng cùng SHA-256 + Buffer đã dùng trong content/sync để chạy RN/Hermes.
function ownerFingerprint(learning: LearningState, device: DeviceSettings): string {
  const json = JSON.stringify([learning, device, getCachedSpeechPreferences()], (_, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : value);
  return bytesToHex(sha256(Buffer.from(json, 'utf8')));
}

function pristineLearning(learning: LearningState, device: DeviceSettings): boolean {
  return !learning.onboarding && !learning.lessonsDone && !learning.freezes &&
    !learning.reviewedQuestDay && !learning.advancedQuestDay && !learning.lessonQuestDay &&
    !learning.lessonsByDaySince && !learning.toneWeek &&
    !learning.badges.length && !learning.attempts.length && !learning.mistakes?.length &&
    !learning.frozenDays?.length && !learning.pendingFreezeSpends?.length &&
    [learning.xpByDay, learning.studySecondsByDay, learning.lessons, learning.testedOut,
      learning.srs, learning.drafts, learning.badgeMeta, learning.knownAt, learning.toneStats,
      learning.lessonsByDay]
      .every(value => !value || Object.keys(value).length === 0) &&
    !Object.values(consentsOf(device)).some(Boolean);
}

/** Tài khoản đang chờ người học trả lời "Khôi phục tài khoản?": chưa gửi hay kéo gì. */
let heldUser: string | undefined;
let takeover: Promise<void> | undefined;

function unresolvedLocalQueue():boolean{
  return rec.outbox.length>0||Boolean(rec.failedEvents?.length)||Boolean(rec.batchUnacked);
}
const retentionError=()=>Object.assign(new Error('Local events cannot yet be safely moved'),{kind:'sync-pending'});
function sameSession(a:SessionUser,b:SessionUser):boolean{
  return a?.userId===b?.userId&&a?.kind===b?.kind;
}
function verifiedSource(user:SessionUser):RetainedHandover['verifiedSource']{
  return user&&user.userId===rec.owner&&!rec.ownerConflict&&(!rec.ownerKind||rec.ownerKind===user.kind)&&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.userId)?{userId:user.userId,kind:user.kind}:null;
}
/** The old disk bytes and latest memory are separate evidence. Only the learner
 * and sync storage keys are read; no credential/notification/chat stores. */
async function captureRetention(source:RetainedHandover['verifiedSource']):Promise<string>{
  await retryLearningSave();
  await writeQueue;
  const learning=await waitForLearningHydration();
  const syncCurrent=JSON.stringify(rec), learningCurrent=JSON.stringify(learning);
  const device=getDeviceSettings();
  const deviceCurrent=JSON.stringify(device);
  // The old draft namespace has no immutable owner. A mixed/legacy snapshot
  // with unknown draft bytes or unverified learning cannot be deleted as A.
  if(source&&(!pristineLearning(learning,device)&&
     (rec.ownerStateFingerprint!==ownerFingerprint(learning,device)||Object.keys(learning.drafts??{}).length)))source=null;
  const syncDisk=await AsyncStorage.getItem(SYNC_STORAGE_KEY);
  if(source&&syncDisk!==null){
    const disk=JSON.parse(syncDisk) as {owner?:unknown;ownerKind?:unknown};
    if(disk.owner!==source.userId||(disk.ownerKind!==undefined&&disk.ownerKind!==source.kind))source=null;
  }
  let learningDisk=await AsyncStorage.getItem(LEARNING_STORAGE_KEY);
  let comparableCurrent=learningCurrent;
  // Scoped envelopes and old unowned drafts stay in the original store during
  // public reset. Retain the persisted public view separately, not the private
  // bytes of unrelated learners, while preserving old-format raw bytes intact.
  if(learningDisk!==null){
    const disk=JSON.parse(learningDisk) as Record<string,unknown>;
    if(Object.hasOwn(disk,'ownedLessonDrafts')){
      const publicFields=(value:Record<string,unknown>)=>Object.fromEntries(
        Object.entries(value).filter(([key])=>key!=='ownedLessonDrafts'&&key!=='drafts'));
      learningDisk=JSON.stringify(publicFields(disk));
      comparableCurrent=JSON.stringify(publicFields(JSON.parse(learningCurrent)));
    }
  }
  // A non-identical persisted public view is opaque until its ownership is
  // proven; keep it in UNKNOWN rather than allowing deletion as a known owner.
  const canonical=(raw:string)=>JSON.stringify(JSON.parse(raw),(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
    ?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0)):v);
  if(source&&learningDisk!==null&&canonical(learningDisk)!==canonical(comparableCurrent))source=null;
  const key=await retainHandover({version:1,recordedOwner:rec.owner,verifiedSource:source,
    syncDisk,syncCurrent,learningDisk,learningCurrent,deviceCurrent});
  if(syncCurrent!==JSON.stringify(rec)||learningCurrent!==JSON.stringify(await waitForLearningHydration())||
     deviceCurrent!==JSON.stringify(getDeviceSettings()))throw retentionError();
  return key;
}
/** Clear public learner state before importing any target data, even offline.
 * Readback prevents an acknowledged no-op write from binding A's data to B. */
async function isolateRetainedLearning(){
  await resetLearningState();
  const current=await waitForLearningHydration();
  const saved=await AsyncStorage.getItem(LEARNING_STORAGE_KEY);
  if(saved===null)throw retentionError();
  const disk=JSON.parse(saved) as Record<string,unknown>;
  const expected={...current} as Record<string,unknown>;
  if(Object.hasOwn(disk,'ownedLessonDrafts')){
    delete disk.ownedLessonDrafts;delete disk.drafts;delete expected.drafts;
  }
  if(JSON.stringify(disk)!==JSON.stringify(expected))throw retentionError();
  await applySyncedDeviceSettings({voiceConsent:false,cameraConsent:false,liveConsent:false,liveVideoConsent:false,dailyGoal:10});
  const raw=await AsyncStorage.getItem(DEVICE_STORAGE_KEY);
  if(!raw)throw retentionError();
  const device=JSON.parse(raw) as Record<string,unknown>;
  if(device.voiceConsent!==false||device.cameraConsent!==false||device.liveConsent!==false||
     device.liveVideoConsent!==false||device.dailyGoal!==10)throw retentionError();
}

async function takeOverLocal(user: { userId: string; kind: 'guest' | 'account' }, revision: number): Promise<void> {
  applying = true;
  try {
    const handover = rec.handover!;
    // A previously interrupted older handover may lack an archive pointer.
    // Quarantine unresolved queues even in that case; never fall back to upload.
    const quarantine=handover.how==='quarantine'||unresolvedLocalQueue();
    const how = quarantine?'quarantine':handover.to === user.userId ? handover.how : 'upload';
    if(quarantine){
      const retained=handover.retained?await readRetainedHandover(handover.retained):undefined;
      if(retained&&retained.recordedOwner!==rec.owner)throw retentionError();
      // Re-capture latest old bytes after auth latency (e.g. a learner/time edit).
      // The original pre-auth archive remains immutable. No B owner attribution.
      const withoutHandover=(raw:string)=>{const parsed=JSON.parse(raw);delete parsed.handover;return JSON.stringify(parsed);};
      const unchanged=retained&&withoutHandover(retained.syncCurrent)===withoutHandover(JSON.stringify(rec))&&
        retained.learningCurrent===JSON.stringify(await waitForLearningHydration())&&
        retained.deviceCurrent===JSON.stringify(getDeviceSettings());
      // Any edit after auth started may be mixed-owner; preserve it as UNKNOWN,
      // never attribute the new bytes to the earlier confirmed guest.
      const key=unchanged?handover.retained!:await captureRetention(null);
      rec.handover={how:'quarantine',retained:key,to:user.userId};
      if(!(await save())||await AsyncStorage.getItem(SYNC_STORAGE_KEY)!==JSON.stringify(rec))throw retentionError();
      const before=await session.info();
      if(revision!==ownerRevision||before?.userId!==user.userId||before.kind!==user.kind)throw ownerError();
      await isolateRetainedLearning();
    }
    // A permission granted by the former owner is never a decision of the
    // target owner (including an otherwise authorized progress merge).
    if(!quarantine&&Object.values(consentsOf(getDeviceSettings())).some(Boolean)){
      await applySyncedDeviceSettings({voiceConsent:false,cameraConsent:false,liveConsent:false,liveVideoConsent:false});
    }
    // Dấu dùng băng giữ chuỗi mang mã chủ cũ. Đổi trước khi đổi chủ: tắt app ở giữa thì lần sau làm lại được.
    if (how !== 'replace'&&how!=='quarantine') {
      await applySyncedLearningState(current => current.pendingFreezeSpends?.length ? {
        ...current,
        pendingFreezeSpends: how === 'synced'
          ? current.pendingFreezeSpends.map(spend => ({ ...spend, ownerId: user.userId }))
          : undefined,
      } : current);
    }
    const learning = await waitForLearningHydration();
    const now = await session.info();
    if (revision !== ownerRevision || now?.userId !== user.userId || now.kind !== user.kind) throw ownerError();
    const previous = rec;
    const device = getDeviceSettings();
    rec = how === 'synced' ? { ...rec } : freshPersisted();
    rec.owner = user.userId;
    rec.ownerKind = user.kind;
    rec.ownerConflict = rec.signOut = rec.handover = rec.guestMerged = rec.freshUnowned = undefined;
    rec.ownerStateFingerprint = ownerFingerprint(learning, device);
    if (how === 'replace'||how==='quarantine') rec.replacePending = true;
    if (how === 'upload') {
      rec.mergeCounts = true;
      const at = new Date().toISOString();
      for (const day of learning.frozenDays ?? []) {
        if (DAY_RE.test(day)) pushEvent({ type: 'day.mark', clientEventId: uuid(), at, day, freezeUsed: true });
      }
    }
    if (!(await save())||(how==='quarantine'&&await AsyncStorage.getItem(SYNC_STORAGE_KEY)!==JSON.stringify(rec))) {
      rec = previous;
      throw Object.assign(new Error('Cannot save new owner'), { kind: 'storage-write' });
    }
  } finally {
    applying = false;
  }
}

async function confirmedOwner(): Promise<SyncOwner | null> {
  const revision = ownerRevision;
  const user = await session.info();
  if (revision !== ownerRevision) throw ownerError();
  if(heldUser&&user?.userId===heldUser)return null;
  if (rec.handover) {
    // Dữ liệu trên máy đang chờ chủ mới: chưa có phiên hoặc chưa trả lời khôi phục thì giữ yên, không báo lỗi.
    if (!user || user.userId === heldUser) return null;
    if (user.userId === rec.owner) rec.handover = undefined;
    else {
      takeover ??= takeOverLocal(user, revision).finally(() => { takeover = undefined; });
      await takeover;
    }
  }
  if (!user) {
    if (rec.owner) {
      await markOwnerConflict();
      throw ownerError();
    }
    if (!rec.freshUnowned || rec.ownerConflict) throw ownerError();
    return null;
  }
  if (rec.owner && rec.owner !== user.userId) {
    await markOwnerConflict();
    throw ownerError();
  }
  if (!rec.owner) {
    const fresh = rec.freshUnowned === true && !rec.ownerConflict && !rec.outbox.length && !rec.failedEvents?.length &&
      !rec.replacePending && !rec.signOut;
    if (!fresh) throw ownerError();
    const learning = await waitForLearningHydration();
    const now = await session.info();
    if (revision !== ownerRevision || now?.userId !== user.userId || now.kind !== user.kind) throw ownerError();
    const pristine = pristineLearning(learning, getDeviceSettings());
    // Học khi chưa có phiên, rồi app tạo khách: dữ liệu là của khách đó, kể cả khi đã mở lại app ở giữa.
    if (!pristine && user.kind !== 'guest') {
      // Tài khoản xuất hiện mà không qua `signInKeepingLocal`: người học chưa chọn gộp hay bỏ.
      rec.freshUnowned = undefined;
      await markOwnerConflict();
      throw ownerError();
    }
    // Máy trắng đăng nhập tài khoản đã có: kéo trước, đừng gửi mặc định đè hồ sơ.
    rec.owner = user.userId;
    rec.freshUnowned = undefined;
    if (user.kind === 'account' && pristine) rec.replacePending = true;
    if (!(await save())) throw Object.assign(new Error('Cannot save sync owner'), { kind: 'storage-write' });
  }
  rec.ownerKind = user.kind;
  const scope = { userId: user.userId, kind: user.kind, revision };
  await requireOwner(scope, true);
  if (rec.ownerConflict) {
    const learning = await waitForLearningHydration();
    await requireOwner(scope, true);
    const device = getDeviceSettings();
    const fingerprint = ownerFingerprint(learning, device);
    // Bản cũ chưa có hash: chỉ tự mở lại nếu cả kho học vẫn thật sự trống và bóng đúng mặc định.
    // Nếu có dữ liệu cục bộ không chứng minh được, giữ nguyên cho chủ xử lý rõ ràng.
    const unchanged = rec.ownerStateFingerprint
      ? fingerprint === rec.ownerStateFingerprint
      : pristineLearning(learning, device) &&
        sameJson(profileOf(learning), rec.shadow.profile) &&
        sameJson(preferencesOf(device), rec.shadow.preferences) &&
        Object.keys(rec.shadow.srs).length === 0 && Object.keys(rec.shadow.activity).length === 0 &&
        rec.shadow.consents.length === 0 && rec.shadow.attemptCursor === null &&
        Object.keys(rec.progressShadow.xpByDay).length === 0 && Object.keys(rec.progressShadow.lessons).length === 0 &&
        rec.progressShadow.testedOut.length === 0 && rec.progressShadow.badges.length === 0 &&
        rec.progressShadow.frozenDays.length === 0 && rec.progressShadow.goalDays.length === 0 &&
        rec.progressShadow.scalars === JSON.stringify([0, 0, 10]);
    if (!unchanged) throw ownerError();
    rec.ownerConflict = undefined;
    rec.ownerStateFingerprint = fingerprint;
    if (!(await save())) {
      rec.ownerConflict = true;
      throw Object.assign(new Error('Cannot save owner confirmation'), { kind: 'storage-write' });
    }
  }
  await requireOwner(scope);
  return scope;
}

async function requestForOwner(scope: SyncOwner, events: SyncEvent[]) {
  await requireOwner(scope);
  const res = await request('/v1/sync', {
    method: 'POST',
    body: { events },
    schema: SyncResponseSchema,
    getToken: async rejected => {
      await requireOwner(scope);
      const token = await session.getUserToken({ userId: scope.userId, kind: scope.kind }, rejected);
      await requireOwner(scope);
      return token;
    },
  });
  await requireOwner(scope);
  if (res.snapshot && res.snapshot.userId !== scope.userId) {
    await markOwnerConflict();
    throw ownerError();
  }
  return res;
}
let syncing = false;
let applying = false;
let switching = false;
let pausedReason: 'update-required' | null = null;
let lastError: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let pullInterval: ReturnType<typeof setInterval> | undefined;
let backoff = 0;
let inflight: Promise<boolean> | null = null;
let settlingFreeze = false;
let freezeFlight: Promise<number> | null = null;
let writeQueue: Promise<unknown> = Promise.resolve();
let unsubs: (() => void)[] = [];
let statusSnapshot: SyncStatus = {
  pending: 0,
  failed: 0,
  lastSyncAt: null,
  syncing: false,
  error: null,
  ready: false,
  signOutPending: false,
};

const listeners = new Set<() => void>();

function sessionErrorKind(err: unknown): 'session-reset' | 'session-read' {
  return (err as { code?: string } | null)?.code === 'E_SECURE_STORAGE_RESET'
    ? 'session-reset'
    : 'session-read';
}

function notify() {
  statusSnapshot = {
    pending: rec.outbox.length,
    failed: rec.failedEvents?.length ?? 0,
    lastSyncAt: rec.lastSyncAt,
    syncing,
    error: storageError ?? lastError,
    ready,
    signOutPending: Boolean(rec.signOut),
  };
  for (const fn of listeners) fn();
}

function save(): Promise<boolean> {
  if (!ready) return Promise.resolve(false);
  const payload = JSON.stringify(rec);
  const saved = writeQueue.then(async () => {
    try {
      await AsyncStorage.setItem(SYNC_STORAGE_KEY, payload);
      if (storageError === 'storage-write') {
        storageError = null;
        notify();
      }
      return true;
    } catch {
      storageError = 'storage-write';
      notify();
      return false;
    }
  });
  writeQueue = saved;
  return saved;
}

function pushEvent(e: SyncEvent): boolean {
  // A durable UUID is retired only by ACK or moved to the existing failed queue.
  // If full, keep the source learning data and its old shadow for the next scan.
  if (rec.outbox.length >= OUTBOX_MAX) {
    scanBackpressure = true;
    return false;
  }
  rec.outbox.push(e);
  return true;
}

function queueProgressScalars(learning: LearningState, dailyGoal: DailyGoal, at = new Date().toISOString()): boolean {
  const scalars = progressScalars(learning, dailyGoal);
  if (scalars === rec.progressShadow.scalars) return false;
  if (!pushEvent({
    type: 'progress.set', clientEventId: uuid(), at,
    lessonsDone: Math.max(0, Math.floor(learning.lessonsDone)),
    freezes: clamp(Math.floor(learning.freezes), 0, 2),
    dailyGoal,
  })) return false;
  rec.progressShadow.scalars = scalars;
  return true;
}

let activeConsentAcks = new Set<string>();

function ownerConsentIntents(ownerId: string): ConsentIntent[] {
  return (getDurableConsentIntents?.() ?? []).filter(intent => intent.ownerId === ownerId);
}

/** Durable choices only; never turn a persisted/remote true flag or owner handover into a new grant. */
function queueConsentIntents(scope: SyncOwner, done: ReadonlySet<string> = new Set()): boolean {
  const intents = ownerConsentIntents(scope.userId);
  const proof = new Map(intents.map(intent => [intent.event.clientEventId, intent.event]));
  const withdrawals = [...intents.map(i=>i.event),...rec.outbox,...(rec.failedEvents??[]),...Object.values(rec.consentAcks??{})]
    .filter((event):event is ConsentEvent=>event.type==='consent.revoke');
  const superseded = (event: ConsentEvent) => event.type==='consent.grant' &&
    (isConsentWithdrawalPending?.(scope.userId,event.key) || withdrawals.some(revoke=>revoke.key===event.key&&consentLater(revoke,event)));
  let changed = false;
  const retained: SyncEvent[] = [];
  for (const event of rec.outbox) {
    // Older releases had no explicit provenance. Preserve unverified grants in the existing opaque failed queue,
    // never re-timestamp or send them. A recorded revoke already bound to this confirmed owner is retained verbatim.
    if (event.type === 'consent.grant') {
      const explicit = proof.get(event.clientEventId);
      if (!explicit || !sameConsentEvent(event, explicit) || superseded(event)) {
        (rec.failedEvents ??= []).push(event);
        changed = true;
        continue;
      }
    }
    retained.push(event);
  }
  if (changed) rec.outbox = retained;
  const known = new Set([...rec.outbox, ...(rec.failedEvents ?? [])].map(e => e.clientEventId));
  for (const { event } of intents) {
    if (done.has(event.clientEventId) || activeConsentAcks.has(event.clientEventId) || known.has(event.clientEventId)) continue;
    if (superseded(event)) { (rec.failedEvents??=[]).push(event);known.add(event.clientEventId);changed=true;continue; }
    if (!pushEvent(event)) continue;
    known.add(event.clientEventId);
    changed = true;
  }
  return changed;
}

/** Called by the current user-choice path, before the flags are durably saved in the device store. */
const prepareConsentAction: ConsentAuthority = async (changes, at, commitIf) => {
  const revision = ownerRevision;
  const ownerBefore = rec.owner;
  if (commitIf && !commitIf()) return null;
  if (!(await loadAll()) || switching || pausedReason || revision !== ownerRevision) return null;
  let scope = await confirmedOwner();
  let createdGuest = false;
  if (!scope && rec.freshUnowned && !rec.ownerConflict) {
    // The user just chose a media permission; an ordinary first guest may be created, not an arbitrary new account.
    if (commitIf && !commitIf()) return null;
    await session.getToken();
    scope = await confirmedOwner();
    if (scope?.kind !== 'guest') return null;
    createdGuest = true;
  }
  if (!scope || (!createdGuest && scope.revision !== revision) || (ownerBefore && scope.userId !== ownerBefore) || switching || pausedReason || rec.replacePending || rec.signOut || storageError || (commitIf && !commitIf())) return null;
  await requireOwner(scope);
  const selected = scope;
  const intents: ConsentIntent[] = changes.map(({ key, allowed }) => ({
    ownerId: selected.userId,
    event: allowed
      ? { type: 'consent.grant', key, version: CONSENT_VERSIONS[key], clientEventId: uuid(), at }
      : { type: 'consent.revoke', key, clientEventId: uuid(), at },
  }));
  const isCurrent = async () => {
    if (switching || pausedReason || rec.replacePending || rec.signOut || storageError || (commitIf && !commitIf())) return false;
    try { await requireOwner(selected); } catch { return false; }
    return !switching && !pausedReason && !rec.replacePending && !rec.signOut && !storageError && (!commitIf || commitIf());
  };
  return { intents,isCurrent,
    persistWithdrawal:async()=>{
      if(!await isCurrent())return false;
      // Explicit revoke only. A no-op device write must not lose the already captured owner/UUID/time.
      const withdrawals=intents.map(i=>i.event).filter(e=>e.type==='consent.revoke');
      if(!withdrawals.length)return false;
      const known=new Set([...rec.outbox,...(rec.failedEvents??[])].map(e=>e.clientEventId));
      if(withdrawals.some(e=>!known.has(e.clientEventId))&&rec.outbox.length+withdrawals.filter(e=>!known.has(e.clientEventId)).length>OUTBOX_MAX)return false;
      for(const event of withdrawals)if(!known.has(event.clientEventId))pushEvent(event);
      queueConsentIntents(selected);
      const expected=JSON.stringify(rec);
      if(!(await save())||await AsyncStorage.getItem(SYNC_STORAGE_KEY)!==expected||!await isCurrent())return false;
      schedule(1000);return true;
    },
  };
};
registerConsentAuthority?.(prepareConsentAction);

function rememberConsentAcks(events: SyncEvent[], done: Set<string>) {
  for (const event of events) {
    if (!done.has(event.clientEventId)) continue;
    for (const key of CONSENT_KEYS) {
      if (!validConsentAck(event, key)) continue;
      const previous = rec.consentAcks?.[key];
      if (!previous || consentLater(event, previous)) {
        (rec.consentAcks ??= {})[key] = event;
      }
    }
  }
}

function serverConsentAllowed(key: ConsentKey, snap: ProgressSnapshot, local: ConsentState): boolean {
  if(isConsentWithdrawalPending?.(snap.userId,key))return false;
  const active = snap.consents.filter(c => c.key === key && c.version === CONSENT_VERSIONS[key]);
  if (!active.length) return false;
  const ack = rec.consentAcks?.[key];
  const proofs = ownerConsentIntents(snap.userId).map(intent => intent.event);
  // Unknown old grant data is opaque evidence, not authority and not a blocker of an actual current server grant.
  const unresolved = [...(rec.failedEvents ?? []), ...rec.outbox].filter(
    (e): e is ConsentEvent => knownConsentEvent(e, key) &&
      (e.type === 'consent.revoke' || proofs.some(proof => sameConsentEvent(e, proof))) &&
      (!ack || (e.clientEventId !== ack.clientEventId && !consentLater(ack, e))),
  );
  if (ack?.type === 'consent.revoke' && !active.some(row => Date.parse(row.grantedAt) > Date.parse(ack.at))) return false;
  if (unresolved.some(e => e.type === 'consent.revoke')) return false;
  if (unresolved.some(e => e.type === 'consent.grant')) {
    // Grant đang chờ không thể tự bật quyền đã tắt, kể cả server có grant cũ.
    return local[key] && unresolved.every(e => e.type === 'consent.grant' && e.version === CONSENT_VERSIONS[key]);
  }
  return true;
}

function schedule(ms: number) {
  if (!started || pausedReason || switching) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    void flush();
  }, ms);
}

function readHandover(value: unknown): Handover | undefined {
  const h = value as Partial<Handover> | null | undefined;
  if (h?.how !== 'upload' && h?.how !== 'replace' && h?.how !== 'synced'&&h?.how!=='quarantine') return undefined;
  return { how: h.how, to: typeof h.to === 'string' ? h.to : undefined,
    retained: validRetentionKey(h.retained)?h.retained:undefined };
}

function loadAll(): Promise<boolean> {
  if (ready) return Promise.resolve(true);
  loading ??= (async () => {
    try {
      const [learning, device] = await Promise.all([waitForLearningHydration(), readDeviceSettings(), getSpeechPreferences()]);
      const raw = await AsyncStorage.getItem(SYNC_STORAGE_KEY);
      if (raw !== null) {
        const parsed = JSON.parse(raw) as Partial<Persisted>;
        if (!parsed || !Array.isArray(parsed.outbox) ||
            !parsed.shadow || typeof parsed.shadow !== 'object' || Array.isArray(parsed.shadow)) {
          throw new Error('Invalid sync storage');
        }
        const base = freshPersisted();
        rec = {
          owner: parsed.owner ?? null,
          freshUnowned: parsed.owner == null && parsed.freshUnowned === true && !parsed.ownerConflict ? true : undefined,
          ownerConflict: parsed.ownerConflict === true ? true : undefined,
          ownerStateFingerprint: typeof parsed.ownerStateFingerprint === 'string' && /^[a-f0-9]{64}$/.test(parsed.ownerStateFingerprint)
            ? parsed.ownerStateFingerprint : undefined,
          outbox: parsed.outbox,
          failedEvents: Array.isArray(parsed.failedEvents) ? parsed.failedEvents : [],
          consentAcks: readConsentAcks(parsed.consentAcks),
          batchUnacked:
            parsed.batchUnacked &&
            typeof parsed.batchUnacked.key === 'string' &&
            typeof parsed.batchUnacked.count === 'number'
              ? parsed.batchUnacked
              : undefined,
          shadow: { ...base.shadow, ...parsed.shadow, attemptCounts: readAttemptCounts(parsed.shadow.attemptCounts) },
          progressShadow: { ...base.progressShadow, ...parsed.progressShadow },
          lastSyncAt: parsed.lastSyncAt ?? null,
          replacePending: parsed.replacePending,
          signOut: typeof parsed.signOut?.userId === 'string' && typeof parsed.signOut.everywhere === 'boolean'
            ? parsed.signOut : undefined,
          ownerKind: parsed.ownerKind === 'guest' || parsed.ownerKind === 'account' ? parsed.ownerKind : undefined,
          guestMerged: parsed.guestMerged === true ? true : undefined,
          mergeCounts: parsed.mergeCounts === true ? true : undefined,
          handover: readHandover(parsed.handover),
        };
      } else {
        rec.freshUnowned = pristineLearning(learning, device) ? true : undefined;
      }
      ready = true;
      storageError = null;
      if (raw === null && rec.freshUnowned && !(await save())) {
        ready = false;
        return false;
      }
      return true;
    } catch {
      storageError = 'storage-read';
      return false;
    } finally {
      loading = undefined;
      notify();
    }
  })();
  return loading;
}

type AttemptWire = ProgressSnapshot['attempts'][number];
type LocalAttempt = LearningState['attempts'][number];
type AttemptCounts = Record<string, number>;

// The server snapshot carries these four fields, not a local itemRef or an
// event UUID. Match only their normalized wire values and preserve multiplicity.
function attemptWire(a: Pick<LocalAttempt, 'at' | 'skill' | 'correct' | 'score'>): AttemptWire | null {
  if (!ISO_RE.test(a.at) || !Number.isFinite(Date.parse(a.at))) return null;
  return {
    at: new Date(a.at).toISOString(), skill: toSkill(a.skill), correct: Boolean(a.correct),
    ...(typeof a.score === 'number' && Number.isFinite(a.score) ? { score: clamp(a.score, 0, 100) } : {}),
  };
}
function attemptKey(a: Pick<LocalAttempt, 'at' | 'skill' | 'correct' | 'score'>): string | null {
  const wire = attemptWire(a);
  return wire && JSON.stringify([wire.at, wire.skill, wire.correct, wire.score ?? null]);
}
function countAttempts(attempts: readonly Pick<LocalAttempt, 'at' | 'skill' | 'correct' | 'score'>[]): AttemptCounts {
  const counts: AttemptCounts = {};
  for (const a of attempts) {
    const k = attemptKey(a);
    if (k !== null) counts[k] = (counts[k] ?? 0) + 1;
  }
  return counts;
}
// A malformed new-format shadow cannot safely fall back to a lossy old cursor.
function readAttemptCounts(value: unknown): AttemptCounts | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid attempt shadow');
  const entries = Object.entries(value);
  let total = 0;
  if (entries.length > MAX_ATTEMPTS) throw new Error('Invalid attempt shadow');
  for (const [key, n] of entries) {
    const tuple = JSON.parse(key);
    if (!Array.isArray(tuple) || tuple.length !== 4 || typeof tuple[0] !== 'string' ||
        typeof tuple[1] !== 'string' || typeof tuple[2] !== 'boolean' ||
        (tuple[3] !== null && (typeof tuple[3] !== 'number' || !Number.isFinite(tuple[3]))) ||
        key !== attemptKey({ at: tuple[0], skill: tuple[1], correct: tuple[2], score: tuple[3] ?? undefined }) ||
        !Number.isInteger(n) || n < 1 || n > MAX_ATTEMPTS) throw new Error('Invalid attempt shadow');
    total += n;
    if (total > MAX_ATTEMPTS) throw new Error('Invalid attempt shadow');
  }
  return Object.fromEntries(entries);
}
function retainAttemptCounts(known: AttemptCounts, actual: AttemptCounts): AttemptCounts {
  return Object.fromEntries(Object.entries(actual).flatMap(([key, n]) => {
    const count = Math.min(n, known[key] ?? 0);
    return count > 0 ? [[key, count]] : [];
  }));
}
function knownAttemptCounts(learning: LearningState, sh: Shadow): AttemptCounts {
  const actual = countAttempts(learning.attempts);
  if (sh.attemptCounts !== undefined) return retainAttemptCounts(sh.attemptCounts, actual);
  // A legacy cursor cannot distinguish old same-time occurrences: conservatively
  // keep everything at/before it as previously seen. Never reconstruct missing
  // history. Any durable preexisting attempt UUID counts as queued already.
  const known = countAttempts(learning.attempts.filter(a => sh.attemptCursor !== null && a.at <= sh.attemptCursor));
  const queued = countAttempts([...rec.outbox, ...(rec.failedEvents ?? [])].flatMap(e => e.type === 'attempt.add' ? [e.attempt] : []));
  for (const [key, n] of Object.entries(queued)) known[key] = Math.max(known[key] ?? 0, n);
  return retainAttemptCounts(known, actual);
}
function mergeSnapshotAttempts(current: readonly LocalAttempt[], server: readonly AttemptWire[], known: AttemptCounts, replace: boolean) {
  const seen: AttemptCounts = {};
  const entries: { attempt: LocalAttempt; known: boolean }[] = [];
  if (!replace) for (const a of current) {
    const key = attemptKey(a);
    const n = key === null ? 0 : (seen[key] = (seen[key] ?? 0) + 1);
    entries.push({ attempt: a, known: key !== null && n <= (known[key] ?? 0) });
  }
  const remoteSeen: AttemptCounts = {};
  for (const a of server) {
    const key = attemptKey(a);
    const n = key === null ? 0 : (remoteSeen[key] = (remoteSeen[key] ?? 0) + 1);
    // A real local occurrence not yet queued is not a server echo.
    if (!replace && key !== null && n <= Math.min(seen[key] ?? 0, known[key] ?? 0)) continue;
    entries.push({ attempt: { ...a, itemRef: a.skill }, known: true });
  }
  entries.sort((a, b) => a.attempt.at < b.attempt.at ? -1 : a.attempt.at > b.attempt.at ? 1 : 0);
  // The retained history stays bounded, but do not crowd a real unsent local
  // attempt out with newly pulled server rows. It becomes trim-eligible only
  // after its UUID is durably queued. The next scan immediately sends it.
  const unsent = entries.filter(e => !e.known);
  const keepKnown = Math.max(0, MAX_ATTEMPTS - unsent.length);
  const selected = new Set([...unsent.slice(-MAX_ATTEMPTS),
    ...(keepKnown ? entries.filter(e => e.known).slice(-keepKnown) : [])]);
  const retained = entries.filter(e => selected.has(e));
  return {
    attempts: retained.map(e => e.attempt),
    known: countAttempts(retained.filter(e => e.known).map(e => e.attempt)),
  };
}

async function scan(triggerFlush = true, selected?: SyncOwner, ackedFreezeIds = new Set<string>(), ackedConsentIds = new Set<string>()) {
  if (!ready || applying || switching || settlingFreeze || rec.replacePending) return;
  let scope: SyncOwner | null;
  try {
    scope = selected ?? await confirmedOwner();
    if (!scope) return;
    await requireOwner(scope);
  } catch (err) {
    if (selected) throw err;
    lastError = (err as { kind?: string })?.kind ?? sessionErrorKind(err);
    notify();
    return;
  }
  const learning = await waitForLearningHydration();
  if (applying || switching || settlingFreeze || rec.replacePending) return;
  try {
    await requireOwner(scope);
  } catch (err) {
    if (selected) throw err;
    lastError = (err as { kind?: string })?.kind ?? sessionErrorKind(err);
    notify();
    return;
  }
  // A corrupt/foreign marker must stop the entire owner scan, not enqueue
  // unrelated changes before noticing it.
  const spends = learning.pendingFreezeSpends ?? [];
  const badSpend = spends.some(spend => {
    if (spend.ownerId !== scope!.userId || !learning.frozenDays.includes(spend.day)) return true;
    const queued = [...rec.outbox, ...(rec.failedEvents ?? [])].find(e => e.clientEventId === spend.clientEventId);
    return Boolean(queued && (queued.type !== 'day.mark' || queued.freezeUsed !== true || queued.day !== spend.day || queued.at !== spend.at));
  });
  if (badSpend) {
    await markOwnerConflict(); lastError = 'sync-owner'; notify();
    if (selected) throw ownerError();
    return;
  }
  scanBackpressure = false;
  const device = getDeviceSettings();
  const sh = rec.shadow;
  const psh = rec.progressShadow;
  const at = new Date().toISOString();
  const make = (body: NewSyncEvent, eventAt?: string): SyncEvent =>
    ({ ...body, clientEventId: uuid(), at: eventAt ?? at }) as SyncEvent;

  let changed = false;

  const profile = profileOf(learning);
  if (!sameJson(profile, sh.profile) && pushEvent(make({ type: 'profile.set', profile }))) {
    sh.profile = profile;
    changed = true;
  }

  const prefs = preferencesOf(device);
  if (!sameJson(prefs, sh.preferences) && pushEvent(make({ type: 'preferences.set', preferences: prefs }))) {
    sh.preferences = prefs;
    changed = true;
  }

  for (const card of Object.values(learning.srs)) {
    if (!card.itemRef || card.itemRef.length > 120) continue;
    const j = cardJson(card);
    if (sh.srs[card.itemRef] === j) continue;
    if (!pushEvent(
      make({
        type: 'srs.upsert',
        card: {
          itemRef: card.itemRef,
          front: card.front.slice(0, 300),
          back: card.back.slice(0, 300),
          source: toSkill(card.source),
          ease: clamp(Math.round(card.ease), 100, 1000),
          intervalDays: clamp(Math.round(card.intervalDays), 0, 36500),
          repetitions: clamp(Math.round(card.repetitions), 0, 10000),
          dueAt: toIso(card.dueAt),
        },
      }),
    )) continue;
    sh.srs[card.itemRef] = j;
    changed = true;
  }

  for (const [day, seconds] of Object.entries(learning.studySecondsByDay)) {
    if (!DAY_RE.test(day) || sh.activity[day] === seconds || !(seconds > 0)) continue;
    if (!pushEvent(make({ type: 'activity.set', day, seconds: clamp(Math.round(seconds), 0, 86400) }))) continue;
    sh.activity[day] = seconds;
    changed = true;
  }

  if (queueConsentIntents(scope, ackedConsentIds)) changed = true;

  const known = knownAttemptCounts(learning, sh);
  const seen: AttemptCounts = {};
  let cursor = sh.attemptCursor;
  for (const a of learning.attempts) {
    const wire = attemptWire(a);
    const key = attemptKey(a);
    if (!wire || key === null) continue;
    const n = (seen[key] = (seen[key] ?? 0) + 1);
    if (n <= (known[key] ?? 0)) continue;
    if (!pushEvent(make({ type: 'attempt.add', attempt: wire }, wire.at))) break;
    known[key] = n;
    if (!cursor || wire.at > cursor) cursor = wire.at;
    changed = true;
  }
  if (!sameJson(sh.attemptCounts, known) || sh.attemptCursor !== cursor) {
    sh.attemptCounts = known;
    sh.attemptCursor = cursor;
    changed = true;
  }

  for (const [day, raw] of Object.entries(learning.xpByDay)) {
    if (!DAY_RE.test(day) || !Number.isFinite(raw)) continue;
    const value = Math.round(raw);
    let queued = Math.round(psh.xpByDay[day] ?? 0);
    // Keep the previous high-water mark on a decrease; never manufacture XP.
    while (value > queued) {
      const amount = Math.min(XP_EVENT_MAX, value - queued);
      if (!pushEvent(make({ type: 'xp.add', source: 'path', amount, day }))) break;
      queued += amount;
      psh.xpByDay[day] = queued;
      changed = true;
    }
  }

  for (const [lessonId, l] of Object.entries(learning.lessons)) {
    const score = scoreOf(l.best);
    if ((psh.lessons[lessonId] ?? -1) >= score || lessonId.length < 1 || lessonId.length > 80) continue;
    if (!pushEvent(make({ type: 'lesson.progress', lessonId, status: 'completed', score }))) continue;
    psh.lessons[lessonId] = score;
    changed = true;
  }

  for (const unit of Object.keys(learning.testedOut)) {
    if (psh.testedOut.includes(unit)) continue;
    const lessonId = TESTOUT + unit;
    if (lessonId.length > 80 || !pushEvent(make({ type: 'lesson.progress', lessonId, status: 'completed', score: 100 }))) continue;
    psh.testedOut.push(unit);
    changed = true;
  }

  for (const badge of learning.badges) {
    if (psh.badges.includes(badge) || !BADGE_RE.test(badge)) continue;
    if (!pushEvent(make({ type: 'achievement.earn', key: badge }))) continue;
    psh.badges.push(badge);
    changed = true;
  }

  // Only the explicitly produced, durable owner-bound spend records can create
  // day.mark. Imported historical flags never produce new events by themselves.
  for (const spend of spends) {
    const event: SyncEvent = { type:'day.mark', clientEventId:spend.clientEventId, at:spend.at, day:spend.day, freezeUsed:true };
    const queued = [...rec.outbox, ...(rec.failedEvents ?? [])].find(e => e.clientEventId === event.clientEventId);
    if (queued || ackedFreezeIds.has(event.clientEventId)) continue;
    // Leave the original in learning storage if a backlog is full; never evict an
    // unrelated event to create a freeze mark. The next scan uses the same UUID.
    if (rec.outbox.length >= OUTBOX_MAX - 1) { scanBackpressure = true; break; }
    if (!pushEvent(event)) break;
    changed = true;
  }
  // Đang gộp thì chờ biết số của tài khoản rồi mới gửi (applySnapshot), nếu không máy ít bài sẽ ghi đè tài khoản nhiều bài.
  if (!rec.mergeCounts && queueProgressScalars(learning, dailyGoalOf(device), at)) changed = true;

  const fingerprint = ownerFingerprint(learning, device);
  if (rec.ownerStateFingerprint !== fingerprint) {
    rec.ownerStateFingerprint = fingerprint;
    changed = true;
  }
  if (changed) {
    if (!(await save())) {
      lastError = 'storage-write';
      notify();
      if (selected) throw Object.assign(new Error('Cannot save event IDs'), { kind: 'storage-write' });
      schedule(5_000);
      return;
    }
    notify();
  }
  if (triggerFlush && rec.outbox.length && (changed || scanBackpressure)) schedule(2000);
}

async function applySnapshot(snap: ProgressSnapshot, replace: boolean, scope: SyncOwner, atRequest?: SnapshotRequestState, ackedFreezeIds = new Set<string>(), ackedConsentIds = new Set<string>()) {
  await requireOwner(scope);
  if (snap.userId !== scope.userId) throw ownerError();
  applying = true;
  try {
    const dayFlags = snap.dayFlags ?? { frozen: [], goalMet: [] };
    let freezeDelta = false;
    let appliedFreeze = 0;
    let appliedLessonCount = 0;
    let queuedBalance = false;
    const mergeCounts = !replace && rec.mergeCounts === true;
    let knownAttempts: AttemptCounts = {};
    let knownXp: Record<string, number> = {};
    const priorScalars = rec.progressShadow.scalars;
    await applySyncedLearningState(current => {
      if (!sameOwnerNow(scope) || rec.ownerConflict) throw ownerError();
      const srs: Record<string, SrsCard> = replace ? {} : { ...current.srs };
      for (const c of snap.srs) {
        srs[c.itemRef] = { ...c };
      }

      const studySecondsByDay: Record<string, number> = replace
        ? {}
        : { ...current.studySecondsByDay };
      for (const [d, sec] of Object.entries(snap.activity)) {
        studySecondsByDay[d] = Math.max(studySecondsByDay[d] ?? 0, sec);
      }

      const xpByDay: Record<string, number> = replace ? { ...snap.xp.byDay } : { ...current.xpByDay };
      knownXp = replace ? { ...snap.xp.byDay } : { ...rec.progressShadow.xpByDay };
      if (!replace) for (const d of new Set([...Object.keys(current.xpByDay), ...Object.keys(snap.xp.byDay)])) {
        const local = current.xpByDay[d] ?? 0;
        const queued = rec.progressShadow.xpByDay[d] ?? 0;
        const remote = snap.xp.byDay[d] ?? 0;
        // Merge the known total as before, keeping a real unqueued local delta
        // separate so a larger remote total cannot silently swallow it.
        xpByDay[d] = Math.max(Math.min(local, queued), remote) + Math.max(0, local - queued);
        knownXp[d] = Math.max(queued, remote);
      }

      const lessons: Record<string, LessonRecord> = replace ? {} : { ...current.lessons };
      const testedOut: Record<string, string> = replace ? {} : { ...current.testedOut };
      const nowIso = new Date().toISOString();
      for (const l of snap.lessons) {
        if (l.status !== 'completed') continue;
        if (l.lessonId.startsWith(TESTOUT)) {
          const unit = l.lessonId.slice(TESTOUT.length);
          testedOut[unit] ??= l.completedAt ?? nowIso;
          continue;
        }
        const best = clamp((l.bestScore ?? 0) / 100, 0, 1);
        const prev = lessons[l.lessonId];
        lessons[l.lessonId] = prev
          ? { ...prev, best: Math.max(prev.best, best) }
          : { best, times: 1, at: l.completedAt ?? nowIso };
      }

      const badgeSet = new Set<string>(replace ? [] : current.badges);
      const badgeMeta: LearningState['badgeMeta'] = replace
        ? {}
        : { ...(current.badgeMeta ?? {}) };
      for (const a of snap.achievements) {
        badgeSet.add(a.key);
        if (!badgeMeta[a.key]) {
          badgeMeta[a.key] = { at: a.earnedAt ?? nowIso, seen: true };
        }
      }

      const mergedAttempts = mergeSnapshotAttempts(
        current.attempts, snap.attempts, replace ? {} : knownAttemptCounts(current, rec.shadow), replace,
      );
      const attempts = mergedAttempts.attempts;
      knownAttempts = mergedAttempts.known;

      const ps = snap.progressState;
      const pendingFreezeSpends = replace ? [] : (current.pendingFreezeSpends ?? []).filter(spend =>
        !(spend.ownerId === scope.userId && ackedFreezeIds.has(spend.clientEventId) && dayFlags.frozen.includes(spend.day)));
      if (pendingFreezeSpends.some(spend => spend.ownerId !== scope.userId)) throw ownerError();
      const priorBalance = (() => { try { return JSON.parse(priorScalars)[1]; } catch { return undefined; } })();
      freezeDelta = !replace && atRequest !== undefined &&
        (current.freezes !== atRequest.freezeBalance || current.lessonsDone !== atRequest.lessonCount ||
         (typeof priorBalance === 'number' && current.freezes !== priorBalance));
      queuedBalance = !replace && [...rec.outbox, ...(rec.failedEvents ?? [])].some(e =>
        e.type === 'progress.set' && e.freezes === current.freezes && e.lessonsDone === current.lessonsDone);
      // Acknowledged server balance can decrease. Never use max, which resurrects
      // a freeze already spent on this/another device. Preserve only real local
      // newer work or an unresolved owner-bound event, never a guessed balance.
      appliedFreeze = replace ? ps?.freezes ?? 0 : freezeDelta || queuedBalance || pendingFreezeSpends.length
        ? current.freezes : ps?.freezes ?? current.freezes;
      // Hai lịch sử khác nhau (khách và tài khoản), nên giữ số băng lớn hơn không làm sống lại băng đã dùng.
      if (mergeCounts) appliedFreeze = Math.max(current.freezes, ps?.freezes ?? 0);
      appliedLessonCount = replace ? ps?.lessonsDone ?? Object.keys(lessons).length
        : Math.max(current.lessonsDone, ps?.lessonsDone ?? 0);
      // Server không có sổ số bài theo ngày. Không suy ra từ lần hoàn thành cuối,
      // cũng không để sổ riêng của chủ cũ trở thành lịch sử của chủ đích.
      const incomingHistory = (ps?.lessonsDone ?? 0) > 0 || snap.lessons.length > 0 ||
        Object.values(snap.xp.byDay).some(x => x > 0) || Object.values(snap.activity).some(x => x > 0) ||
        snap.attempts.length > 0 || snap.achievements.length > 0 || snap.srs.length > 0 ||
        dayFlags.frozen.length > 0 || dayFlags.goalMet.length > 0;
      const onboarding = snap.profile?.onboarded
        ? {
            goal: snap.profile.goal ?? current.onboarding?.goal ?? 'daily',
            nativeLang: snap.profile.nativeLang,
            dialect: snap.profile.dialect,
            level: snap.profile.level,
            skipIntro: current.onboarding?.skipIntro ?? false,
          }
        : replace
          ? undefined
          : current.onboarding;

      return {
        ...current,
        xpByDay,
        studySecondsByDay,
        lessons,
        testedOut,
        frozenDays: unionDays(replace ? [] : (current.frozenDays ?? []), dayFlags.frozen),
        pendingFreezeSpends: pendingFreezeSpends.length ? pendingFreezeSpends : undefined,
        badges: [...badgeSet],
        badgeMeta,
        knownAt: replace ? {} : { ...(current.knownAt ?? {}) },
        toneWeek: replace ? null : (current.toneWeek ?? null),
        ...(replace ? {
          lessonsByDay: incomingHistory ? undefined : {},
          lessonsByDaySince: undefined,
          lessonQuestDay: undefined,
          reviewedQuestDay: undefined,
          advancedQuestDay: undefined,
        } : {}),
        srs,
        attempts,
        onboarding,
        lessonsDone: appliedLessonCount,
        freezes: appliedFreeze,
      };
    });

    await requireOwner(scope);
    const localDevice = getDeviceSettings();
    const local = consentsOf(localDevice);
    const localGoal = dailyGoalOf(localDevice);
    const previousGoal = shadowDailyGoal();
    const serverGoal = validDailyGoal(snap.progressState?.dailyGoal) ? snap.progressState.dailyGoal : undefined;
    const actualGoalDelta = !replace && atRequest !== undefined &&
      (localGoal !== atRequest.dailyGoal || localGoal !== previousGoal);
    // Cài đặt thật còn trong hàng lỗi: không tự ghi đè hay tạo lại sự kiện đã có ID.
    const pendingGoal = !replace && [...(rec.failedEvents ?? []), ...rec.outbox]
      .some(e => e.type === 'progress.set' && e.dailyGoal === localGoal);
    const desiredGoal = actualGoalDelta || pendingGoal ? localGoal : serverGoal ?? (replace ? 10 : localGoal);
    // Cùng chủ: nếu người dùng đổi quyền trong lúc pull, ghi đúng thao tác đã thấy
    // trước khi áp snapshot. Nếu scan đã ghi thì bóng khớp, không tạo UUID mới.
    if (!replace) queueConsentIntents(scope, ackedConsentIds);
    const desired = Object.fromEntries(CONSENT_KEYS.map(key =>
      [key, serverConsentAllowed(key, snap, local)])) as ConsentState;
    const devicePatch: Partial<DeviceSettings> = { dailyGoal: desiredGoal };
    if (snap.preferences) {
      const p = snap.preferences;
      setSpeechPreferences(
        {
          dialect: toDialect(p.dialect),
          speed: clamp(p.speed, 0.5, 2.0),
          voiceId: p.voiceId,
        },
        false,
      );
      if (p.persona === 'be_cu_tit' || p.persona === 'co_giao') {
        devicePatch.persona = p.persona;
      }
      devicePatch.correctionLevel = p.correctionLevel;
      devicePatch.uiLanguage = p.uiLanguage === 'en' ? 'en' : 'vi';
    }
    // Snapshot rỗng/phiên bản cũ cũng có nghĩa chưa đồng ý nội dung hiện tại.
    devicePatch.voiceConsent = desired.voice;
    devicePatch.cameraConsent = desired.camera;
    devicePatch.liveConsent = desired.live;
    devicePatch.liveVideoConsent = desired.liveVideo;
    if (Object.keys(devicePatch).length) {
      await applySyncedDeviceSettings(devicePatch, async () => {
        try { await requireOwner(scope); return true; } catch { return false; }
      });
    }

    const learning = await waitForLearningHydration();
    await requireOwner(scope);
    const device = getDeviceSettings();
    rec.owner = snap.userId;
    rec.shadow = {
      profile: profileOf(learning),
      preferences: preferencesOf(device),
      srs: Object.fromEntries(Object.values(learning.srs).map(c => [c.itemRef, cardJson(c)])),
      activity: { ...learning.studySecondsByDay },
      // Bóng phản ánh quyền vừa áp, không nuốt thao tác local mới trong lúc ghi đĩa.
      consents: CONSENT_KEYS.filter(key => desired[key]),
      attemptCursor: replace
        ? (snap.attempts[snap.attempts.length - 1]?.at ?? null)
        : rec.shadow.attemptCursor,
      attemptCounts: retainAttemptCounts(knownAttempts, countAttempts(learning.attempts)),
    };
    const lateFreezeDelta = !replace && (learning.freezes !== appliedFreeze || learning.lessonsDone !== appliedLessonCount);
    const balanceNeedsQueue = !replace && (freezeDelta || lateFreezeDelta) && !queuedBalance;
    // Keep the prior/server shadow for genuinely newer local balance changes,
    // rather than silently treating the new balance as already sent.
    const shadowLearning = balanceNeedsQueue ? { ...learning,
      freezes: snap.progressState?.freezes ?? appliedFreeze,
      lessonsDone: snap.progressState?.lessonsDone ?? appliedLessonCount,
    } : learning;
    rec.progressShadow = {
      xpByDay: knownXp,
      lessons: Object.fromEntries(
        Object.entries(learning.lessons).map(([id, l]) => [id, scoreOf(l.best)]),
      ),
      testedOut: Object.keys(learning.testedOut),
      badges: [...learning.badges],
      frozenDays: unionDays(replace ? [] : rec.progressShadow.frozenDays, dayFlags.frozen),
      goalDays: unionDays(replace ? [] : rec.progressShadow.goalDays, dayFlags.goalMet),
      // Không đưa lựa chọn mục tiêu mới đang chờ gửi vào bóng như thể đã đồng bộ.
      scalars: progressScalars(shadowLearning, actualGoalDelta ? (serverGoal ?? previousGoal) : desiredGoal),
    };
    if (mergeCounts) {
      // Bóng = số thật của tài khoản, để số đã gộp được gửi lên đúng một lần.
      rec.progressShadow.scalars = JSON.stringify([
        snap.progressState?.lessonsDone ?? 0, snap.progressState?.freezes ?? 0, serverGoal ?? 10,
      ]);
      rec.mergeCounts = undefined;
    }
    if (!replace) {
      queueConsentIntents(scope, ackedConsentIds);
      const actualGoal = dailyGoalOf(device);
      if (mergeCounts || actualGoalDelta || actualGoal !== desiredGoal || balanceNeedsQueue) queueProgressScalars(learning, actualGoal);
    }
    rec.ownerStateFingerprint = ownerFingerprint(learning, device);
    if (!(await save())) throw Object.assign(new Error('Cannot save snapshot shadow'), { kind: 'storage-write' });
  } finally {
    applying = false;
  }
}

async function replaceFromServer(scope: SyncOwner) {
  const res = await requestForOwner(scope, []);
  await applySnapshot(res.snapshot, true, scope);
  rec.replacePending = false;
  rec.lastSyncAt = new Date().toISOString();
  if (!(await save())) {
    rec.replacePending = true;
    throw Object.assign(new Error('Cannot save replacement completion'), { kind: 'storage-write' });
  }
}

async function doFlush(pull: boolean): Promise<boolean> {
  if (!(await loadAll())) {
    schedule(5_000);
    return false;
  }
  if (switching || pausedReason) return false;
  if (settlingFreeze) { schedule(2_000); return false; }
  try {
    await retryLearningSave();
  } catch {
    lastError = 'storage-write';
    notify();
    schedule(5_000);
    return false;
  }
  if (lastError === 'storage-write') {
    lastError = null;
    notify();
  }
  let scope: SyncOwner | null;
  try {
    scope = await confirmedOwner();
    if (!scope) return true;
    if (switching || pausedReason) return false;
    await scan(false, scope);
  } catch (err) {
    lastError = (err as { kind?: string })?.kind ?? sessionErrorKind(err);
    notify();
    if (lastError !== 'session-reset' && lastError !== 'sync-owner') {
      backoff = Math.min(60_000, backoff ? backoff * 3 : 5_000);
      schedule(backoff);
    }
    return false;
  }
  if (storageError === 'storage-write' && !(await save())) {
    schedule(5_000);
    return false;
  }
  if (switching || pausedReason) return false;
  if (settlingFreeze) { schedule(2_000); return false; }
  if (!rec.outbox.length && !pull && !rec.replacePending) {
    if (lastError === 'session-read' || lastError === 'session-reset' || lastError === 'sync-owner') {
      lastError = null;
      notify();
    }
    return true;
  }

  syncing = true;
  notify();
  const ackedConsentIds = new Set<string>();
  activeConsentAcks = ackedConsentIds;
  try {
    if (rec.replacePending) {
      await replaceFromServer(scope);
      lastError = null;
      backoff = 0;
      return true;
    }
    let movedFailed = false;
    const ackedFreezeIds = new Set<string>();
    do {
      const batch = rec.outbox.slice(0, BATCH);
      const deviceAtRequest = getDeviceSettings();
      const learningAtRequest = await waitForLearningHydration();
      const atRequest: SnapshotRequestState = {
        consents: consentsOf(deviceAtRequest), dailyGoal: dailyGoalOf(deviceAtRequest),
        freezeBalance: learningAtRequest.freezes, lessonCount: learningAtRequest.lessonsDone,
      };
      const res = await requestForOwner(scope, batch);
      await requireOwner(scope);
      const done = new Set([...res.accepted, ...res.duplicates]);
      rememberConsentAcks(batch, done);
      for (const event of batch) if (done.has(event.clientEventId) && (event.type === 'consent.grant' || event.type === 'consent.revoke')) ackedConsentIds.add(event.clientEventId);
      for (const event of batch) if (event.type === 'day.mark' && event.freezeUsed === true && done.has(event.clientEventId)) ackedFreezeIds.add(event.clientEventId);
      if (batch.length && !batch.some(e => done.has(e.clientEventId))) {
        const batchKey = batch.map(e => e.clientEventId).join(',');
        const count = rec.batchUnacked?.key === batchKey ? rec.batchUnacked.count + 1 : 1;
        if (count < MAX_UNACKED_BATCH_ATTEMPTS) {
          rec.batchUnacked = { key: batchKey, count };
          throw new Error('Sync did not acknowledge any event in the batch');
        }
        // Chuyển batch kẹt sang hàng lỗi (giữ nguyên, không xóa) để phần sau và pull vẫn chạy.
        const batchIds = new Set(batch.map(e => e.clientEventId));
        rec.failedEvents = [...(rec.failedEvents ?? []), ...batch];
        rec.outbox = rec.outbox.filter(e => !batchIds.has(e.clientEventId));
        rec.batchUnacked = undefined;
        movedFailed = true;
        await save();
      } else {
        rec.batchUnacked = undefined;
        rec.outbox = rec.outbox.filter(e => !done.has(e.clientEventId));
        rec.lastSyncAt = new Date().toISOString();
      }
      // Resume a full-queue scan only when ACK/quarantine has actually freed
      // space, before applying any server snapshot that could hide unsent work.
      if (scanBackpressure && rec.outbox.length < OUTBOX_MAX) await scan(false, scope, ackedFreezeIds, ackedConsentIds);
      if (rec.outbox.length) continue;
      if (!res.snapshot) break;
      await applySnapshot(res.snapshot, false, scope, atRequest, ackedFreezeIds, ackedConsentIds);
      const latest = await waitForLearningHydration();
      const pendingXp = Object.entries(latest.xpByDay).some(([day, xp]) =>
        DAY_RE.test(day) && Number.isFinite(xp) && Math.round(xp) > (rec.progressShadow.xpByDay[day] ?? 0));
      const counts = countAttempts(latest.attempts);
      const pendingAttempts = Object.entries(counts).some(([key, n]) => n > (rec.shadow.attemptCounts?.[key] ?? 0));
      if (pendingXp || pendingAttempts) await scan(false, scope, ackedFreezeIds, ackedConsentIds);
    } while (rec.outbox.length);
    lastError = movedFailed ? 'sync-unacked' : null;
    backoff = 0;
    return true;
  } catch (err) {
    const kind = (err as { kind?: string } | null)?.kind ?? 'error';
    lastError = kind;
    if (kind === 'update-required') {
      pausedReason = 'update-required';
      return false;
    }
    if (kind !== 'sync-owner') {
      backoff = Math.min(60_000, backoff ? backoff * 3 : 5_000);
      schedule(backoff);
    }
    return false;
  } finally {
    syncing = false;
    if (!(await save())) schedule(5_000);
    else if (ackedConsentIds.size && scope) {
      try {
        if(await AsyncStorage.getItem(SYNC_STORAGE_KEY)!==JSON.stringify(rec))throw Error('consent_ack_storage_readback');
        await retireDurableConsentIntents?.(scope.userId, ackedConsentIds);
      } catch { schedule(5_000); }
    }
    if (activeConsentAcks === ackedConsentIds) activeConsentAcks = new Set();
    notify();
  }
}

/** Web PathHome entry: spend only after hydrated, verified local owner and no
 * unresolved balance. Works offline for an existing locally confirmed account;
 * exact spend UUIDs are stored with the actual calendar/balance before sync.
 */
export function settleHomeFreezes(now = new Date()): Promise<number> {
  if (freezeFlight) return freezeFlight;
  const previous = inflight;
  const task = (async () => {
    if (previous) await previous;
    if (!(await loadAll()) || inflight || applying || switching || rec.replacePending || rec.signOut || pausedReason) return 0;
    settlingFreeze = true;
    let scope: SyncOwner | null = null;
    let used = 0;
    try {
      scope = await confirmedOwner();
      if (!scope || rec.replacePending || rec.signOut || rec.failedEvents?.some(e => e.type === 'progress.set' || e.type === 'day.mark' && e.freezeUsed)) return 0;
      await retryLearningSave();
      const current = await waitForLearningHydration();
      await requireOwner(scope);
      // An older pending mark without corresponding local calendar cannot prove
      // balance; keep the imported queue intact and wait for a real snapshot.
      if (rec.outbox.some(e => e.type === 'day.mark' && e.freezeUsed && !current.frozenDays.includes(e.day))) return 0;
      const captured = scope;
      used = await settleOwnedFreezes(captured.userId, () => sameOwnerNow(captured) && !rec.ownerConflict && !switching && !applying && !rec.replacePending && !rec.signOut, uuid, now);
      await requireOwner(captured);
    } catch (err) {
      lastError = (err as { kind?: string })?.kind ?? 'freeze-local';
      notify();
      return 0;
    } finally { settlingFreeze = false; }
    if (!scope || !sameOwnerNow(scope)) return 0;
    // Even on a restart, scanning the durable marker creates the original event,
    // not one reconstructed from dates. Existing owner-bound sync retries it.
    try { await scan(true, scope); } catch { schedule(5_000); }
    return sameOwnerNow(scope) && !rec.ownerConflict ? used : 0;
  })().finally(() => { if (freezeFlight === task) freezeFlight = null; });
  freezeFlight = task;
  return task;
}

export function flush(opts: { pull?: boolean } = {}): Promise<boolean> {
  clearTimeout(timer);
  inflight ??= doFlush(Boolean(opts.pull)).finally(() => {
    inflight = null;
  }).then(ok => {
    if (ok && rec.signOut && !signOutAttempt && !switching && started) {
      void finishSignOut().catch(() => undefined);
    }
    return ok;
  });
  return inflight;
}

/** A direct APK handoff is allowed only after the *current*, already confirmed
 * user's local source and unchanged pending UUIDs are durably readable. No
 * owner creation/replacement, source copy or upload just to obtain a proof. */
export type LocalUpdateProof = { isCurrent: () => boolean; verify: () => Promise<boolean> };
type LocalUpdateCheckpoint=Pick<LocalUpdateProof,'isCurrent'>;
const UPDATE_LOCAL_PROOF_MS = 5000;
const UPDATE_NETWORK_FLUSH_MS = 3000;
function updateOwnerStable(scope: SyncOwner): boolean {
  return started && ready && !storageError && sameOwnerNow(scope) && rec.ownerKind === scope.kind &&
    !rec.ownerConflict && !rec.handover && !rec.replacePending && !rec.signOut &&
    !rec.guestMerged && !rec.mergeCounts && !heldUser && !takeover &&
    !switching && !applying && !settlingFreeze && !freezeFlight && !signOutAttempt;
}
function updateQueueValid():boolean{
  const rows=[...rec.outbox,...(rec.failedEvents??[])];
  const ids=rows.map(e=>e?.clientEventId);
  return !ids.some(id=>typeof id!=='string'||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))&&
    new Set(ids).size===ids.length&&rows.every(e=>SyncEventSchema.safeParse(e).success);
}
async function updateStorageCheckpoint(scope: SyncOwner, scanLocal: boolean,
                                       live: () => boolean): Promise<LocalUpdateCheckpoint | null> {
  try {
    if (!live() || !updateOwnerStable(scope) || !updateQueueValid() || (scanLocal && inflight)) return null;
    const user = await session.info();
    if (user?.userId !== scope.userId || user.kind !== scope.kind || !updateOwnerStable(scope)) return null;
    const [learning,device,speech,social] = await Promise.all([
      learningUpdateProof(), deviceUpdateProof(), speechUpdateProof(),
      socialOutboxStore.updateProof(scope.userId,async(cid,id,ref)=>{
        const {resolveManagedOutboxMedia} = await import('../friends/mediaPicker');
        await resolveManagedOutboxMedia(scope.userId,cid,id,ref);
      }),
    ]);
    const localCurrent = () => Boolean(learning?.() && device?.() && speech?.() && social?.());
    if (!live() || !updateOwnerStable(scope) || !localCurrent() || (scanLocal && inflight)) return null;
    // Existing local scan creates IDs only for genuinely unsent local mutations,
    // never calls a provider or network. A full queue remains on disk untouched.
    if (scanLocal) await scan(false,scope);
    // On a still-running bounded network request, do not race a local scan.
    // Newly changed unsent learning/device state must wait for a safe scan.
    if (!scanLocal && rec.ownerStateFingerprint !== ownerFingerprint(await waitForLearningHydration(),getDeviceSettings())) return null;
    if (!live() || !updateOwnerStable(scope) || !localCurrent() || !updateQueueValid()) return null;
    const queue = writeQueue;
    await queue;
    const digest = (raw:string) => bytesToHex(sha256(Buffer.from(raw,'utf8')));
    const expected = digest(JSON.stringify(rec));
    // Malformed or duplicate event IDs are not a verified queue.
    if(!updateQueueValid())return null;
    const current = () => live() && updateOwnerStable(scope) && writeQueue===queue &&
      localCurrent() && digest(JSON.stringify(rec))===expected;
    const raw = await AsyncStorage.getItem(SYNC_STORAGE_KEY);
    if(raw===null||digest(raw)!==expected||!current())return null;
    const lastUser=await session.info();
    return lastUser?.userId===scope.userId && lastUser.kind===scope.kind && current() ? {isCurrent:current}:null;
  }catch{return null;}
}
async function boundedUpdateCheckpoint(scope:SyncOwner,scanLocal:boolean):Promise<LocalUpdateCheckpoint|null>{
  let live=true, timeout:ReturnType<typeof setTimeout>|undefined;
  try{
    return await Promise.race([
      updateStorageCheckpoint(scope,scanLocal,()=>live),
      new Promise<null>(resolve=>{timeout=setTimeout(()=>{live=false;resolve(null);},UPDATE_LOCAL_PROOF_MS);}),
    ]);
  }finally{clearTimeout(timeout);}
}
/** No-op/failed/unverified writes or owner transitions block handoff. The
 * bounded network attempt is optional, and only starts AFTER local proof.
 * If its ACK arrives after timeout, the persisted original event UUIDs are
 * still safe for replay; re-check storage and same-owner generation at handoff. */
export async function prepareLocalUpdate():Promise<LocalUpdateProof|null>{
  try{
    if(!started||!ready||storageError||inflight)return null;
    const revision=ownerRevision;
    const user=await session.info();
    if(!user||user.userId!==rec.owner||user.kind!==rec.ownerKind||revision!==ownerRevision)return null;
    const scope={userId:user.userId,kind:user.kind,revision};
    if(!updateOwnerStable(scope))return null;
    const before=await boundedUpdateCheckpoint(scope,true);
    if(!before?.isCurrent())return null;
    if(!pausedReason){
      let timeout:ReturnType<typeof setTimeout>|undefined;
      try {
        await Promise.race([flush().catch(()=>false),new Promise<boolean>(resolve=>{timeout=setTimeout(()=>resolve(false),UPDATE_NETWORK_FLUSH_MS);})]);
      }finally{clearTimeout(timeout);}
    }
    // The server may have retired backed-up UUIDs or a new mutation may have
    // appeared. Revalidate the actual bytes, never take network success as proof.
    const final=await boundedUpdateCheckpoint(scope,!inflight);
    if(!final?.isCurrent())return null;
    return {isCurrent:final.isCurrent,verify:async()=>{
      // Scheduler may await a new manifest/installer ticket after local proof.
      // Re-read exact durable bytes once more at that boundary, without scanning
      // or initiating any further network operation.
      if(!final.isCurrent())return false;
      const checked=await boundedUpdateCheckpoint(scope,false);
      return Boolean(checked?.isCurrent()&&final.isCurrent());
    }};
  }catch{return null;}
}

let signOutAttempt = false;
let revokingSession = false;

async function finishSignOut(): Promise<boolean> {
  if (signOutAttempt || !rec.signOut || switching) return false;
  signOutAttempt = true;
  const intent = rec.signOut;
  let retryIntent = false;
  try {
    const user = await session.info();
    if (user?.userId !== intent.userId || rec.owner !== intent.userId) {
      if (rec.owner) await markOwnerConflict();
      lastError = 'sync-owner';
      notify();
      return false;
    }
    retryIntent = true;
    if (!(await flush()) || rec.signOut !== intent || switching) return false;
    revokingSession = true;
    await resetLocalSync(async () => {
      if ((await session.info())?.userId !== intent.userId) throw new Error('session-changed');
      await session.logout(intent.everywhere);
    }, () => clearLocalAccountData(intent.userId));
    return true;
  } catch (error) {
    const kind = (error as { kind?: string } | null)?.kind;
    if (kind === 'offline' || kind === 'timeout') return false;
    throw error;
  } finally {
    revokingSession = false;
    signOutAttempt = false;
    if (retryIntent && rec.signOut) schedule(5_000);
  }
}

export async function requestSignOut(everywhere: boolean): Promise<boolean> {
  if (!(await loadAll()) || switching) throw new Error('Cannot read local sync data');
  const user = await session.info();
  if (!user) {
    if (rec.owner && !rec.handover) await markOwnerConflict();
    return true;
  }
  if (rec.handover || (!rec.owner && rec.freshUnowned)) await confirmedOwner();
  if (rec.owner !== user.userId || (rec.signOut && rec.signOut.userId !== user.userId)) {
    if (rec.owner) await markOwnerConflict();
    lastError = 'sync-owner';
    notify();
    return false;
  }
  rec.signOut ??= { userId: user.userId, everywhere };
  if (!(await save())) throw new Error('Cannot save sign-out request');
  notify();
  return finishSignOut();
}

export async function cancelSignOut(): Promise<void> {
  if (revokingSession) return;
  rec.signOut = undefined;
  await save();
  notify();
}

export async function signOutKeepLocal(): Promise<void> {
  if (!(await loadAll()) || switching) throw new Error('Cannot read local sync data');
  switching = true;
  clearTimeout(timer);
  try {
    await inflight?.catch(() => undefined);
    const selected = await session.info();
    if (!selected) return;
    if (rec.owner && rec.owner !== selected.userId) {
      await markOwnerConflict();
    } else if (rec.signOut?.userId === selected.userId) {
      await cancelSignOut();
    }
    const current = await session.info();
    if (current?.userId !== selected.userId || current.kind !== selected.kind) throw ownerError();
    await session.logout();
    // Giữ chủ, outbox và bóng để đăng nhập lại đúng tài khoản bị khóa.
    lastError = null;
    await clearAccountExports(false);
  } finally {
    switching = false;
    await scan(false);
    await save();
    notify();
  }
}

export async function syncNow(): Promise<boolean> {
  let user: Awaited<ReturnType<typeof session.info>>;
  try {
    user = await session.info();
  } catch (err) {
    lastError = sessionErrorKind(err);
    notify();
    throw err;
  }
  if (!user) {
    if (!(await loadAll()) || (!rec.handover &&
        (!rec.freshUnowned || rec.ownerConflict || rec.owner || rec.outbox.length || rec.failedEvents?.length))) {
      lastError = 'sync-owner';
      notify();
      return false;
    }
    // Chỉ thao tác đồng bộ rõ ràng mới được mở khách.
    await session.getToken();
  }
  return flush({ pull: true });
}

/** Google merge phải giữ đúng khách của vé và hết hàng đợi; discard là lựa chọn riêng. */
interface GuestSwitchGuard {
  expectedGuestId: string;
  requireFlushed: boolean;
}

export async function pullAndReplace(
  switchAccount?: () => Promise<unknown>,
  guard?: GuestSwitchGuard,
): Promise<void> {
  if (pausedReason) throw Object.assign(new Error('sync paused'), { kind: pausedReason });
  if (!(await loadAll()) || switching) throw new Error('Cannot switch the local sync account');
  switching = true;
  clearTimeout(timer);
  let preserveOriginalOnFailure=false;
  try {
    await inflight?.catch(() => undefined);
    let guardedFingerprint: string | undefined;
    if (guard) {
      const revision = ownerRevision;
      const user = await session.info();
      const learning = await waitForLearningHydration();
      const current = await session.info();
      const guestOwnsData = rec.owner === user?.userId || (!guard.requireFlushed && !rec.owner &&
        rec.freshUnowned && !rec.outbox.length && !rec.failedEvents?.length &&
        pristineLearning(learning, getDeviceSettings()));
      if (ownerRevision !== revision || user?.kind !== 'guest' || user.userId !== guard.expectedGuestId ||
          current?.kind !== 'guest' || current.userId !== user.userId || !guestOwnsData ||
          rec.ownerConflict || rec.replacePending || storageError || rec.signOut) throw ownerError();
      if (guard.requireFlushed) {
        guardedFingerprint = ownerFingerprint(learning, getDeviceSettings());
        if (lastError || rec.outbox.length || rec.failedEvents?.length ||
            guardedFingerprint !== rec.ownerStateFingerprint) {
          throw Object.assign(new Error('Local events are not fully synced'), { kind: 'sync-pending' });
        }
      }
    }
    const source=await session.info();
    const priorHandover=rec.handover;
    let retained:string|undefined;
    const localBeforeSwitch=await waitForLearningHydration();
    if(unresolvedLocalQueue()||(!guard?.requireFlushed&&!pristineLearning(localBeforeSwitch,getDeviceSettings()))){
      // requireFlushed above must still refuse unresolved queue; only an
      // explicit replacement can isolate retained data without transferring it.
      if(guard?.requireFlushed)throw retentionError();
      retained=await captureRetention(verifiedSource(source)).catch(()=>{
        preserveOriginalOnFailure=true;lastError='sync-pending';throw retentionError();
      });
      if(!sameSession(source,await session.info()))throw ownerError();
      rec.handover={how:'quarantine',retained};
      if(!(await save())||await AsyncStorage.getItem(SYNC_STORAGE_KEY)!==JSON.stringify(rec)){
        rec.handover=priorHandover;preserveOriginalOnFailure=true;lastError='sync-pending';throw retentionError();
      }
    }
    try{await switchAccount?.();}
    catch(err){
      if(retained){rec.handover=priorHandover;await save();}
      throw err;
    }
    const revision = ownerRevision;
    const user = await session.info();
    const learning = await waitForLearningHydration();
    const current = await session.info();
    if (!user || ownerRevision !== revision || current?.userId !== user.userId || current.kind !== user.kind) throw ownerError();
    if (guardedFingerprint !== undefined && ownerFingerprint(learning, getDeviceSettings()) !== guardedFingerprint) {
      // Nếu dữ liệu thay đổi trong lúc request merge đang bay, server có thể đã gộp.
      // Giữ nguyên dữ liệu cũ/bóng/ID; không tự thay hay gửi phần chưa chứng minh.
      await markOwnerConflict();
      throw ownerError();
    }
    if(retained){
      if(user.userId===rec.owner){
        // Same owner keeps both active queues. Only real acknowledgments can
        // remove its unresolved rows; no reset for a same-owner recovery.
        rec.handover=priorHandover;
        await save();
        return;
      }
      rec.handover={how:'quarantine',retained,to:user.userId};
      if(!(await save()))throw retentionError();
      await takeOverLocal(user,revision);
      const scope={userId:user.userId,kind:user.kind,revision};
      try{await replaceFromServer(scope);}
      catch(err){lastError=(err as {kind?:string})?.kind??'error';backoff=5_000;schedule(backoff);throw err;}
      lastError=null;return;
    }
    // Chỉ đường đổi chủ có chủ đích mới được thay chủ. Lưu đích trước khi kéo.
    if(rec.owner!==user.userId&&Object.values(consentsOf(getDeviceSettings())).some(Boolean)){
      await applySyncedDeviceSettings({voiceConsent:false,cameraConsent:false,liveConsent:false,liveVideoConsent:false});
    }
    rec.owner = user.userId;
    rec.ownerKind = user.kind;
    rec.handover = rec.guestMerged = rec.mergeCounts = undefined;
    rec.freshUnowned = undefined;
    rec.ownerConflict = undefined;
    // Chốt ảnh trên máy trước đường thay rõ ràng: khi mất mạng phải tiếp tục đúng đích.
    rec.ownerStateFingerprint = ownerFingerprint(learning, getDeviceSettings());
    rec.signOut = undefined;
    rec.outbox = [];
    rec.failedEvents = [];
    rec.consentAcks = undefined;
    rec.batchUnacked = undefined;
    rec.replacePending = true;
    if (!(await save())) throw new Error('Cannot save replacement owner');
    const scope = { userId: user.userId, kind: user.kind, revision };
    try {
      await replaceFromServer(scope);
    } catch (err) {
      lastError = (err as { kind?: string } | null)?.kind ?? 'error';
      backoff = 5_000;
      schedule(backoff);
      throw err;
    }
    lastError = null;
  } finally {
    switching = false;
    // A failed pre-auth archive must not even normalize/overwrite the old raw
    // sync record in finally. Original bytes remain available to that owner.
    if(!preserveOriginalOnFailure)save();
    notify();
    if (rec.outbox.length) schedule(2000);
  }
}

/** Cách xử lý tiến độ trên máy khi vào một tài khoản có sẵn (cùng nghĩa với web). */
export type LocalChoice = 'merge' | 'replace';

/** Không tính giây học: bộ đếm chạy cả khi chỉ mở màn, nên máy nào cũng "có tiến độ" sau ít phút (như web). */
function hasProgress(learning: LearningState): boolean {
  return Object.keys(learning.srs).length > 0 || learning.attempts.length > 0 || learning.lessonsDone > 0 ||
    Object.values(learning.xpByDay).some(xp => xp > 0);
}

type SessionUser = Awaited<ReturnType<typeof session.info>>;
const mergedElsewhere = () => rec.guestMerged === true || session.blockedReason() === 'merged_elsewhere';
/**
 * Dữ liệu trên máy là của khách đang dùng, của khách mà phiên đã mất, hoặc của người học chưa từng có phiên
 * (`freshUnowned`: máy trắng lúc cài, mọi thứ sau đó đều học trên chính máy này).
 */
const guestOwnsLocal = (user: SessionUser) => rec.owner === null
  ? rec.freshUnowned === true && !rec.ownerConflict && user?.kind !== 'account'
  : user ? user.kind === 'guest' && user.userId === rec.owner : rec.ownerKind === 'guest' || mergedElsewhere();

/** Có cần hỏi "gộp hay chỉ dùng tiến độ của tài khoản" trước khi đăng nhập bằng mật khẩu không. */
export async function needsLocalChoice(): Promise<boolean> {
  if (!(await loadAll()) || mergedElsewhere()) return false;
  const user = await session.info();
  const learning=await waitForLearningHydration();
  return (guestOwnsLocal(user)||rec.owner===null) &&
    (hasProgress(learning)||unresolvedLocalQueue());
}

/**
 * Đăng nhập (hoặc đăng ký) khi trên máy có dữ liệu của khách. Phiên đổi sang người khác thì dữ liệu máy đi theo `choice`;
 * không truyền thì tự chọn: khách đã gộp ở máy khác chỉ gửi nốt, có tiến độ thì mang theo, máy trắng thì lấy của tài khoản.
 * Lỗi mạng SAU khi đã đăng nhập không ném ra: lựa chọn đã lưu, engine tự làm nốt.
 */
export async function signInKeepingLocal<T extends object>(signIn: () => Promise<T>, choice?: LocalChoice): Promise<T> {
  const holdFor = async (result: T): Promise<SessionUser> => {
    const user = await session.info();
    heldUser = user && (result as { restorable?: unknown }).restorable ? user.userId : undefined;
    return user;
  };
  if(!(await loadAll()))throw retentionError();
  const source=await session.info();
  const unresolvedOrUnknown=()=>unresolvedLocalQueue()||
    (rec.owner===null&&!rec.freshUnowned&&!pristineLearning(learningForChoice,getDeviceSettings()));
  let learningForChoice=await waitForLearningHydration();
  if(switching||pausedReason){
    if(unresolvedOrUnknown())throw retentionError();
    const result=await signIn();await holdFor(result);return result;
  }
  // For a known current guest with only pending events, an explicit merge
  // may first genuinely flush exact IDs. A quarantine is still required if
  // even one unresolved/failed row survives. Never use B's token for this.
  if(choice==='merge'&&source?.kind==='guest'&&rec.owner===source.userId&&!rec.ownerConflict&&
    rec.outbox.length&&!rec.failedEvents?.length){
    await flush({pull:true}).catch(()=>false);
    if(!sameSession(source,await session.info()))throw ownerError();
    learningForChoice=await waitForLearningHydration();
  }
  if(!guestOwnsLocal(source)&&!unresolvedOrUnknown()){
    const result=await signIn();await holdFor(result);return result;
  }
  let result: T;
  let moved = false;
  switching = true;
  clearTimeout(timer);
  try {
    await inflight?.catch(() => undefined);
    await freezeFlight?.catch(() => undefined);
    if(!sameSession(source,await session.info()))throw ownerError();
    learningForChoice=await waitForLearningHydration();
    const quarantine=unresolvedOrUnknown();
    const how = quarantine?'quarantine':choice === 'merge' ? 'upload' : choice ??
      (mergedElsewhere() ? 'synced' : hasProgress(learningForChoice) ? 'upload' : 'replace');
    const before = rec.handover;
    let retained:string|undefined;
    if(quarantine){
      // Establish durable original retention before touching credentials.
      retained=await captureRetention(verifiedSource(source)).catch(()=>{lastError='sync-pending';throw retentionError();});
      if(!sameSession(source,await session.info()))throw ownerError();
    }
    rec.handover = { how, retained };
    if (!(await save())||(quarantine&&await AsyncStorage.getItem(SYNC_STORAGE_KEY)!==JSON.stringify(rec))) {
      rec.handover = before;
      throw quarantine?retentionError():Object.assign(new Error('Cannot save sign-in choice'), { kind: 'storage-write' });
    }
    try {
      result = await signIn();
    } catch (err) {
      rec.handover = before;
      await save();
      throw err;
    }
    const user = await holdFor(result);
    moved = Boolean(user && user.userId !== rec.owner);
    rec.handover = moved ? { how, retained, to: user!.userId } : before;
    await save();
    // Isolate even when a pending-deletion account has not approved a pull.
    if(moved&&quarantine&&heldUser===user!.userId){
      await takeOverLocal(user!,ownerRevision).catch(()=>{lastError='sync-pending';});
    }
  } finally {
    switching = false;
    notify();
  }
  if (!moved) schedule(0); // khách được nâng cấp giữ nguyên mã, hoặc Google cần hỏi gộp
  else if (!heldUser) await flush({ pull: true }).catch(() => false);
  return result;
}

/** Người học đã đồng ý khôi phục tài khoản: giờ mới gửi/kéo dữ liệu. */
export async function finishRestoredSignIn(): Promise<void> {
  heldUser = undefined;
  await flush({ pull: true }).catch(() => false);
}

let resetting: Promise<void> | undefined;
type DeletionScope={ownerId:string;clearOwnerOnly:()=>Promise<void>};

export function resetLocalSync(
  deleteAccount?: () => Promise<unknown>,
  clearDeviceData?: () => Promise<void>,
  deletionScope?: DeletionScope,
): Promise<void> {
  if (resetting) {
    return deleteAccount || deletionScope
      ? resetting.then(() => resetLocalSync(deleteAccount, clearDeviceData,deletionScope))
      : resetting;
  }
  if (switching && deleteAccount) return Promise.reject(new Error('Cannot switch the local sync account'));
  switching = true;
  clearTimeout(timer);
  resetting = (async () => {
    try {
      await inflight?.catch(() => undefined);
      await loading;
      if(deletionScope&&!(await loadAll()))throw new Error('owner-deletion-local-unverified');
      await deleteAccount?.();

      if(deletionScope){
        const learning=await waitForLearningHydration();
        if(rec.owner!==deletionScope.ownerId){
          await deletionScope.clearOwnerOnly();
          // No other owner's queue, shadow, device preferences or learning is
          // cleared. Unknown non-pristine local bytes remain blocked/unresolved.
          if((!rec.owner&&(!rec.freshUnowned||rec.ownerConflict||!pristineLearning(learning,getDeviceSettings())))||
            (rec.ownerConflict&&(!rec.ownerStateFingerprint||ownerFingerprint(learning,getDeviceSettings())!==rec.ownerStateFingerprint)))
            throw new Error('owner-deletion-unowned-retained');
          return;
        }
        if(rec.ownerConflict&&(!rec.ownerStateFingerprint||
          ownerFingerprint(learning,getDeviceSettings())!==rec.ownerStateFingerprint)){
          await deletionScope.clearOwnerOnly();
          throw new Error('owner-deletion-unowned-retained');
        }
      }
      rec = freshPersisted();
      ready = true;
      storageError = null;
      lastError = null;
      backoff = 0;
      const results = await Promise.allSettled([resetLearningState(), clearDeviceData?.(), save()]);
      const failed = results.find(result => result.status === 'rejected');
      if (failed) throw failed.reason;
      if (storageError) throw new Error('Cannot clear local sync data');
      rec.freshUnowned = pristineLearning(await waitForLearningHydration(), getDeviceSettings()) ? true : undefined;
      if (!(await save())) throw new Error('Cannot save fresh sync state');
    } finally {
      switching = false;
      resetting = undefined;
      notify();
      if (rec.outbox.length) schedule(2000);
    }
  })();
  return resetting;
}

export function getSyncStatus(): SyncStatus {
  return statusSnapshot;
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    cb => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => statusSnapshot,
  );
}

export function startAccountSync(): () => void {
  if (started) return stopAccountSync;
  started = true;
  const run = ++lifecycle;
  const current = () => started && run === lifecycle;

  unsubs.push(subscribeLearningChanges(() => void scan(true)));
  unsubs.push(
    subscribeDeviceSettingsChanges(source => {
      if (source === 'local') void scan(true);
    }),
  );
  unsubs.push(subscribeSpeechPreferences(() => void scan(true)));

  const appStateSub = AppState.addEventListener('change', state => {
    if (!current()) return;
    if (state === 'active') {
      void session
        .info()
        .then(user => {
          if (current() && user) void flush({ pull: true });
        })
        .catch(err => {
          if (!current()) return;
          lastError = sessionErrorKind(err);
          notify();
        });
    } else if (state === 'background' || state === 'inactive') {
      void flush();
    }
  });
  unsubs.push(() => appStateSub.remove());

  const offUser = session.onUserChange(event => {
    ownerRevision++;
    if (event.reason === 'merged-elsewhere' && ready && rec.owner) {
      rec.guestMerged = true;
      void save();
    }
    if (ready && !switching && !rec.handover && rec.owner && event.userId !== rec.owner && event.deletedOwnerId!==rec.owner) {
      void markOwnerConflict().catch(() => undefined);
    }
    if (event.reason === 'remote-deleted') {
      // Exact ID from verified SERVER account_deleted, not last UI identity,
      // owner inferred from current storage, or a generic null-session event.
      const deletedOwner=event.deletedOwnerId;
      const deletionRevision=ownerRevision;
      if(deletedOwner)void(async()=>{
        if(!(await loadAll()))return;
        if(ownerRevision!==deletionRevision||switching){
          await clearLocalChatHistory(deletedOwner);return;
        }
        await resetLocalSync(undefined,()=>clearLocalAccountData(deletedOwner),
          {ownerId:deletedOwner,clearOwnerOnly:()=>clearLocalChatHistory(deletedOwner)});
        await markOwnerLearningCleanup(deletedOwner);
      })().catch(()=>undefined);
    } else if (event.userId && !switching) {
      schedule(0);
    }
  });
  unsubs.push(offUser);

  pullInterval = setInterval(() => {
    if (!current() || AppState.currentState !== 'active' || pausedReason || switching) return;
    void session
      .info()
      .then(user => {
        if (current() && user) void flush({ pull: true });
      })
      .catch(err => {
        if (!current()) return;
        lastError = sessionErrorKind(err);
        notify();
      });
  }, 300_000);

  void loadAll().then(async loaded => {
    if (!current()) return;
    if (!loaded) {
      schedule(5_000);
      return;
    }
    if (!current()) return;
    let has = false;
    try {
      const info = await session.info();
      has = Boolean(info);
    } catch (err) {
      if (!current()) return;
      lastError = sessionErrorKind(err);
      notify();
      if (lastError !== 'session-reset') schedule(5_000);
      return;
    }
    if (current() && (has || rec.outbox.length || rec.replacePending || rec.signOut)) {
      void flush({ pull: has });
    }
  });

  return stopAccountSync;
}

export function pauseSync(reason: 'update-required'): void {
  pausedReason = reason;
  clearTimeout(timer);
  notify();
}

export function resumeSync(): void {
  if (pausedReason !== 'update-required') return;
  pausedReason = null;
  if (started && !switching && (rec.outbox.length || rec.replacePending)) {
    schedule(2000);
  }
  notify();
}

export function stopAccountSync(): void {
  started = false;
  clearTimeout(timer);
  clearInterval(pullInterval);
  timer = undefined;
  pullInterval = undefined;
  for (const fn of unsubs) fn();
  unsubs = [];
}
