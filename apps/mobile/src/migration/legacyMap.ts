/**
 * Chuyển đúng kho Capacitor đã có bằng dữ liệu lưu, không nạp phiên/AsyncStorage/App
 * hoặc tạo event mới. Mọi bản lưu lạ/hỏng hoặc trường thiết yếu chưa có đường
 * chuyển an toàn đều dừng trước khi ghi bất cứ dữ liệu RN nào.
 */
import { z } from 'zod';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { Buffer } from 'buffer';
import { SyncEventSchema, SyncCardSchema, SyncAttemptSchema } from '@vietlearning/contracts/api/account';
import { prepareLegacySocialOutbox } from '../friends/socialOutboxStore';

export const TARGETS = {
  learning: 'cutit_rn_learning_v1', sync: 'cutit_rn_sync_v1',
  device: 'cutit_rn_device_settings', speech: 'cutit_rn_speech_preferences',
  toneGym: 'cutit_rn_tone_gym_v1', welcome: 'cutit_rn_welcome_seen',
} as const;
export const MIGRATION_JOURNAL = 'cutit_rn_legacy_migration_v1';
export const ARCHIVE_PREFIX = 'cutit_rn_legacy_archive_v1:';
const FIXED_KEYS = new Set([
  'becutit.learner', 'becutit.progress', 'becutit.device', 'becutit.sync',
  'becutit.welcome', 'becutit.learner-tour', 'becutit.theme', 'becutit.toneGym',
]);
export const MAX_RETAINED_DRAFT_COUNT = 2_147_483_647; // native Int count of keys, never their values
const OWNER = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIMIT = 1_900_000; // bảo toàn: không thử ghi một ô quá lớn của SQLite.
export type Source = {
  status: 'ready' | 'inProgress';
  ownerId: string;
  kind: 'guest' | 'account';
  legacy: Record<string, string>;
  authOnly?: boolean;
  retainedChatHistory?: boolean;
  retainedFeedbackDraft?: boolean;
  retainedUnownedDraftCount?: number;
  /** Chỉ các hàng IDB đúng owner; thông tin vô chủ là số bản ghi do native chứng minh. */
  legacySocialOutbox?: unknown;
};
/** Chỉ metadata có/không (và số pending được native chứng minh), tuyệt đối không nội dung vô chủ. */
export type RetainedNotice = { chat?: true; feedback?: true; socialCount?: number; draftCount?: number };
export class LegacyMapError extends Error {
  constructor(readonly reason: string) { super(reason); this.name = 'LegacyMapError'; }
}
const fail = (reason: string): never => { throw new LegacyMapError(reason); };
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : v);
}
export const digest = (text: string) => bytesToHex(sha256(Buffer.from(text, 'utf8')));
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => {
  const d = new Date(s + 'T00:00:00Z');
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === s;
});
const iso = z.string().refine(s => /^\d{4}-\d{2}-\d{2}T/.test(s) && Number.isFinite(Date.parse(s)));
const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const key = z.string().min(1).max(300).refine(s => !['__proto__', 'constructor', 'prototype'].includes(s));
const record = <T extends z.ZodType>(schema: T) => z.record(key, schema);
const dayCounts = z.record(day, count);
const dialect = z.enum(['north', 'central', 'south']);
const language = z.enum(['vi', 'en']);
const correction = z.enum(['gentle', 'strict', 'off']);
const persona = z.enum(['be_cu_tit', 'co_giao']);
const profile = z.object({
  onboarded: z.boolean(), skipIntro: z.boolean().optional().default(false),
  level: z.number().int().min(1).max(6), goal: z.string().max(40).nullable(),
  nativeLang: z.string().min(2).max(12), dialect,
}).strict();
const prefs = z.object({
  voiceId: z.string().min(1).max(120), speed: z.number().min(.5).max(2),
  dialect, correctionLevel: correction, persona, uiLanguage: language,
}).strict();
const defaultProfile = { onboarded: false, skipIntro: false, level: 1, goal: null, nativeLang: 'en', dialect: 'north' as const };
const defaultPrefs = { voiceId: 'vi-VN-Standard-A', speed: 1, dialect: 'north' as const, correctionLevel: 'gentle' as const, persona: 'be_cu_tit' as const, uiLanguage: 'vi' as const };
const validVoices = { north: ['vi-VN-Standard-A', 'vi-VN-Standard-B'], central: ['vi-VN-Standard-D'], south: ['vi-VN-Standard-C'] };
const voiceCompatible = (p: z.infer<typeof prefs>) => validVoices[p.dialect].includes(p.voiceId);
const localCard = SyncCardSchema.extend({ front: z.string().max(10000), back: z.string().max(10000) }).strict();
const learnerSchema = z.object({
  profile, preferences: prefs, languageChosen: z.boolean().optional(),
  srs: record(localCard).default({}), attempts: z.array(SyncAttemptSchema.strict()).max(1000).default([]),
  activity: dayCounts.default({}), consents: record(z.boolean()).default({}),
  cameraConsentNeedsRefresh: z.boolean().optional(), seenLead: z.number().nullable().optional(),
}).strict();
const lesson = z.object({ best: z.number().min(0).max(1), times: count, at: iso }).strict();
const badge = z.object({ at: iso, seen: z.boolean() }).strict();
const tone = z.object({ n: count, sum: count }).strict().refine(t => t.sum <= t.n * 100);
const goal = z.union([z.literal(5), z.literal(10), z.literal(15), z.literal(20)]);
const reminder = z.object({ enabled: z.boolean(), hour: z.number().int().min(7).max(21), minute: z.number().int().min(0).max(59) }).strict();
const progress = z.object({
  xpByDay: dayCounts.default({}), lessons: record(lesson).default({}), lessonsDone: count.default(0),
  testedOut: record(iso).default({}), freezes: z.number().int().min(0).max(2).default(0),
  frozenDays: z.array(day).default([]), dailyGoal: goal.default(10),
  reminder: reminder.default({ enabled: false, hour: 19, minute: 0 }),
  mistakes: z.array(z.object({ key, at: iso }).strict()).max(30).default([]),
  toneStats: record(tone).default({}), badges: record(badge).default({}),
  lessonsByDay: dayCounts.default({}), knownAt: record(day).default({}),
  toneWeek: z.object({ week: day, base: record(tone) }).strict().nullable().default(null),
  dailyQuest: z.object({ day, bits: z.number().int().min(1).max(7) }).strict().optional(),
}).strict();
const theme = z.enum(['light', 'dark', 'system']);
const deviceSchema = z.object({
  theme: theme.optional(), reducedMotion: z.boolean().default(false),
  sfx: z.boolean().default(true), haptics: z.boolean().default(true), music: z.boolean().default(true),
  musicTrack: z.enum(['rotate','sang-lang','chieu-dong','trau-ve']).default('rotate'),
  musicVolume: z.number().min(0).max(1).default(.35),
  listeningExercises: z.boolean().default(true), speakingExercises: z.boolean().default(true),
  seenBubbleIntro: z.boolean().optional(), lastHomeReminderDay: day.nullable().optional(),
}).strict();
const shadow = z.object({
  profile, preferences: prefs, srs: record(z.string()), activity: dayCounts,
  consents: z.array(key), attemptCursor: iso.nullable(),
}).strict();
const progressShadow = z.object({
  xpByDay: dayCounts, lessons: record(z.number().int().min(0).max(100)),
  testedOut: z.array(key), frozenDays: z.array(day), goalDays: z.array(day),
  scalars: z.string(), badges: z.array(key).optional(),
}).strict();
const sync = z.object({
  owner: z.string().regex(OWNER), outbox: z.array(SyncEventSchema).max(5000),
  shadow, progressShadow: progressShadow.optional(), lastSyncAt: iso.nullable(),
  replacePending: z.boolean().optional(), mergeFrom: z.string().nullable().optional(),
  signOutPending: z.boolean().optional(), cameraConsentVersion: z.string().optional(),
}).strict();
const emptyProgressShadow = { xpByDay: {}, lessons: {}, testedOut: [], frozenDays: [], goalDays: [], badges: [], scalars: '[0,0,10]' };
const toneGym = z.object({
  version: z.literal(1),
  byDay: z.record(day, z.record(z.enum(['ngang','huyen','sac','hoi','nga','nang']), z.object({ n: count, c: count }).strict().refine(t => t.c <= t.n))),
}).strict();
// Old source stored a sparse map of tone entries. z.partialRecord accepts exactly those present.
const gymSchema = toneGym.extend({ byDay: z.record(day, z.partialRecord(z.enum(['ngang','huyen','sac','hoi','nga','nang']), z.object({ n: count, c: count }).strict().refine(t => t.c <= t.n))) });
const keysNonempty = (v: object) => Object.keys(v).length > 0;
function parseJson(raw: string): unknown {
  try { return JSON.parse(raw); } catch { return fail('legacy-invalid-json'); }
}
function check<T extends z.ZodType>(schema: T, value: unknown, reason = 'legacy-invalid-data'): z.infer<T> {
  const r = schema.safeParse(value);
  return r.success ? r.data : fail(reason);
}
function envelope<T extends z.ZodType>(raw: string | undefined, schema: T, versions: number[], fallback: unknown): z.infer<T> {
  if (raw === undefined) return check(schema, fallback);
  const value = check(z.object({ version: z.number().int(), state: z.unknown() }).strict(), parseJson(raw));
  if (!versions.includes(value.version)) return fail('legacy-version-unsupported');
  return check(schema, value.state);
}
function assertSource(source: Source) {
  if (!source || !['ready','inProgress'].includes(source.status) || !OWNER.test(source.ownerId) ||
      !['guest','account'].includes(source.kind) || !source.legacy || typeof source.legacy !== 'object' ||
      Array.isArray(source.legacy)) fail('legacy-owner-unknown');
  if ([source.retainedChatHistory,source.retainedFeedbackDraft,source.authOnly]
    .some(v=>v!==undefined&&typeof v!=='boolean')) fail('legacy-invalid-data');
  const drafts = source.retainedUnownedDraftCount;
  if (drafts!==undefined&&(!Number.isSafeInteger(drafts)||drafts<0||drafts>MAX_RETAINED_DRAFT_COUNT))
    fail('legacy-invalid-data');
  if (source.authOnly && (source.retainedChatHistory || source.retainedFeedbackDraft || source.legacySocialOutbox!==undefined)) fail('legacy-owner-unconfirmed');
  const entries = Object.entries(source.legacy);
  if (entries.length > 128 || entries.some(([k,v]) => !FIXED_KEYS.has(k) ||
      typeof v !== 'string' || v.length > 2_000_000) ||
      entries.reduce((n,[,v]) => n + v.length, 0) > 4_000_000) fail('legacy-invalid-data');
}
const toProfile = (p: z.infer<typeof profile>) => {
  const { skipIntro: _, ...mapped } = p;
  return mapped;
};
export interface MigrationPlan {
  ownerId: string; sourceDigest: string; records: Record<string,string>; retained: string[]; unownedRetained: RetainedNotice;
}
export function mapLegacy(source: Source, _mappedAt = Date.now()): MigrationPlan {
  assertSource(source);
  const l = source.legacy;
  const ownerId = source.ownerId;
  let social: ReturnType<typeof prepareLegacySocialOutbox>|undefined;
  if(source.legacySocialOutbox!==undefined){
    const envelope=source.legacySocialOutbox;
    // No unknown top-level/raw unowned row may cross the trusted native interface.
    if(!envelope||typeof envelope!=='object'||Array.isArray(envelope)||
        Object.keys(envelope).some(k=>!['version','ownerId','storeKey','rows','retainedUnknownCount','retainedUnownedCount'].includes(k)))
      return fail('legacy-social-recovery-required');
    try{social=prepareLegacySocialOutbox(envelope,ownerId);}
    catch{return fail('legacy-social-recovery-required');}
    if(Buffer.byteLength(social.value,'utf8')>LIMIT)return fail('legacy-too-large');
  }
  const unownedRetained: RetainedNotice = {
    ...(source.retainedChatHistory ? {chat:true as const}:{}),
    ...(source.retainedFeedbackDraft ? {feedback:true as const}:{}),
    ...(social?.retainedUnownedCount?{socialCount:social.retainedUnownedCount}:{}),
    ...(source.retainedUnownedDraftCount?{draftCount:source.retainedUnownedDraftCount}:{}),
  };
  const sourceDigest = digest(canonical({ ownerId, kind: source.kind, authOnly: source.authOnly === true, legacy: l, unownedRetained, ...(social?{legacySocialOutbox:source.legacySocialOutbox}:{}) }));
  const retained: string[] = [];
  const archive: Record<string,unknown> = {};
  const result: Record<string,string> = {};
  const write = (k: string, v: unknown) => {
    const encoded = JSON.stringify(v);
    if (Buffer.byteLength(encoded,'utf8') > LIMIT) fail('legacy-too-large');
    result[k] = encoded;
  };
  // Native chỉ báo hiện diện/số lượng dữ liệu vô chủ; không có body chat/feedback/draft trong JS.
  // Nguồn WebView giữ nguyên, không nhập vào tài khoản hiện tại và không gửi.
  if (keysNonempty(unownedRetained)) {
    archive.unownedRetained = unownedRetained;
    if (unownedRetained.chat) retained.push('unowned-chat-original');
    if (unownedRetained.feedback) retained.push('unowned-feedback-original');
    if (unownedRetained.socialCount) retained.push('unowned-social-source-records');
    if (unownedRetained.draftCount) retained.push('unowned-draft-original');
  }
  if(social){
    // Write only owner-proven ledger, never original cache/unowned rows. Migrated
    // rows are review-required; no network/App/session module initialized here.
    result[social.key]=social.value;
    archive.socialRecovery={ownedRows:social.count,unownedSourceRecords:social.retainedUnownedCount};
    retained.push('social-original-preserved');
  }
  const device = envelope(l['becutit.device'], deviceSchema, [0,1], {});
  const selectedTheme = device.theme ?? (l['becutit.theme'] === undefined ? 'light' : check(theme,l['becutit.theme']));
  const localDevice = { theme: selectedTheme, sfx: device.sfx, haptics: device.haptics, music: device.music,
    musicTrack: device.musicTrack, musicVolume: device.musicVolume, reducedMotion: device.reducedMotion,
    listening: device.listeningExercises, speaking: device.speakingExercises };
  const noConsent = { voiceConsent:false,cameraConsent:false,liveConsent:false,liveVideoConsent:false };
  if (device.seenBubbleIntro !== undefined || device.lastHomeReminderDay !== undefined) {
    archive.deviceHistory = { seenBubbleIntro:device.seenBubbleIntro,lastHomeReminderDay:device.lastHomeReminderDay };
    retained.push('device-history');
  }
  if (l['becutit.learner-tour'] !== undefined) { archive.learnerTour = l['becutit.learner-tour']; retained.push('tour-history'); }
  const markWelcome = l['becutit.welcome'] === '1';
  // Welcome target is a scalar string, not JSON string containing quotes.
  if (markWelcome) result[TARGETS.welcome] = '1';
  if (source.authOnly) {
    if (Object.keys(l).some(k=>!['becutit.device','becutit.theme','becutit.welcome','becutit.learner-tour'].includes(k))) fail('legacy-owner-unconfirmed');
    write(TARGETS.device, { ...localDevice,...noConsent });
    write(TARGETS.sync, {
      owner:ownerId,outbox:[],shadow:{profile:toProfile(defaultProfile),preferences:defaultPrefs,srs:{},activity:{},consents:[],attemptCursor:null},
      progressShadow:emptyProgressShadow,lastSyncAt:null,replacePending:true,
    });
  } else {
    if (l['becutit.sync'] === undefined) fail('legacy-owner-unconfirmed');
    const rawSync = parseJson(l['becutit.sync']);
    const q = check(sync,rawSync);
    const originalQueue = (rawSync as {outbox: unknown}).outbox;
    if (canonical(originalQueue) !== canonical(q.outbox)) fail('legacy-event-unsupported');
    if (q.owner !== ownerId || q.replacePending || q.mergeFrom || q.signOutPending) fail('legacy-owner-unconfirmed');
    if (new Set(q.outbox.map(e=>e.clientEventId)).size !== q.outbox.length) fail('legacy-duplicate-event');
    const a = envelope(l['becutit.learner'], learnerSchema,[4], { profile:q.shadow.profile,preferences:q.shadow.preferences });
    const p = envelope(l['becutit.progress'], progress,[0,1],{});
    const rawProgress = l['becutit.progress']===undefined?null:parseJson(l['becutit.progress']) as {state:{lessonsByDay?:unknown}};
    const hadDailyCounts = rawProgress!==null && rawProgress.state.lessonsByDay!==undefined;
    if (!voiceCompatible(a.preferences) || !voiceCompatible(q.shadow.preferences)) fail('legacy-voice-unsupported');
    if (Object.entries(a.srs).some(([id,c])=>id!==c.itemRef)) fail('legacy-invalid-data');
    // Bóng cũ phải có cấu trúc chuẩn, không biến dữ liệu hỏng thành event ngẫu nhiên.
    for (const [id,raw] of Object.entries(q.shadow.srs)) {
      const fields = check(z.tuple([z.string(),z.string(),z.string(),count,count,count,iso]),parseJson(raw));
      if (!id || JSON.stringify(fields) !== raw) fail('legacy-shadow-unsupported');
    }
    const ps = q.progressShadow ?? emptyProgressShadow;
    if ((!q.progressShadow && (keysNonempty(p.xpByDay)||keysNonempty(p.lessons)||p.lessonsDone||keysNonempty(p.testedOut)||p.freezes||p.frozenDays.length||keysNonempty(p.badges))) ||
        (q.progressShadow && q.progressShadow.badges === undefined && keysNonempty(p.badges))) fail('legacy-shadow-unsupported');
    check(z.tuple([count,z.number().int().min(0).max(2),goal]),parseJson(ps.scalars),'legacy-shadow-unsupported');
    // Bản cũ không có chủ bất biến cho bản nháp (kể cả fingerprint/seed khớp).
    // Chỉ count trong notice/journal; tuyệt đối không gán nháp hoặc lưu raw dưới owner hiện tại.
    const onboarding = a.profile.onboarded ? {
      goal:a.profile.goal ?? '',nativeLang:a.profile.nativeLang,dialect:a.profile.dialect,
      level:a.profile.level,skipIntro:a.profile.skipIntro,
    } : undefined;
    write(TARGETS.learning,{
      xpByDay:p.xpByDay,studySecondsByDay:a.activity,lessons:p.lessons,lessonsDone:p.lessonsDone,
      testedOut:p.testedOut,badges:Object.keys(p.badges),badgeMeta:p.badges,
      knownAt:p.knownAt,toneWeek:p.toneWeek,onboarding,drafts:{},freezes:p.freezes,frozenDays:p.frozenDays,
      mistakes:p.mistakes,attempts:a.attempts.map(at=>({...at,itemRef:at.skill})),toneStats:p.toneStats,srs:a.srs,
      ...((hadDailyCounts || (!p.lessonsDone && !keysNonempty(p.lessons))) ? {lessonsByDay:p.lessonsByDay} : {}),
      ...(p.dailyQuest && p.dailyQuest.bits & 1 ? {lessonQuestDay:p.dailyQuest.day}:{}),
      ...(p.dailyQuest && p.dailyQuest.bits & 2 ? {reviewedQuestDay:p.dailyQuest.day}:{}),
      ...(p.dailyQuest && p.dailyQuest.bits & 4 ? {advancedQuestDay:p.dailyQuest.day}:{}),
    });
    write(TARGETS.device, {
      ...localDevice,...noConsent, dailyGoal:p.dailyGoal,
      studyReminder:p.reminder.enabled?p.reminder.hour*60+p.reminder.minute:null,
      persona:a.preferences.persona,correctionLevel:a.preferences.correctionLevel,uiLanguage:a.preferences.uiLanguage,
    });
    write(TARGETS.speech,{dialect:a.preferences.dialect,voiceId:a.preferences.voiceId,speed:a.preferences.speed});
    if (l['becutit.toneGym'] !== undefined) {
      write(TARGETS.toneGym,check(gymSchema,parseJson(l['becutit.toneGym'])).byDay);
    }
    // Giữ UUID/thời điểm/payload gốc. Quyền chưa có xác nhận phiên bản server không tự bật,
    // bóng local tương ứng false để lần quét đầu không tự sinh grant hoặc revoke.
    // Các grant/revoke ĐÃ CÓ trong outbox vẫn đi nguyên sự kiện của người học.
    archive.legacyConsent = { local:a.consents, shadow:q.shadow.consents, cameraConsentVersion:q.cameraConsentVersion, cameraConsentNeedsRefresh:a.cameraConsentNeedsRefresh };
    if (a.languageChosen !== undefined || a.seenLead !== undefined) archive.learnerLocal = { languageChosen:a.languageChosen, seenLead:a.seenLead };
    write(TARGETS.sync,{
      owner:ownerId, outbox:q.outbox,
      shadow:{...q.shadow,profile:toProfile(q.shadow.profile),consents:[]},
      progressShadow:{...ps,badges:ps.badges??[]},
      lastSyncAt:q.lastSyncAt,
    });
  }
  if (keysNonempty(archive)) write(ARCHIVE_PREFIX+ownerId,{owner:ownerId,sourceDigest,retained,archive});
  return { ownerId,sourceDigest,records:result,retained,unownedRetained };
}
