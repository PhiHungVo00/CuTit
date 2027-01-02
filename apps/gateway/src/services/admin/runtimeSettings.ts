import {
  ADMIN_RUNTIME_LIMIT_FLOORS,
  CHAT_LIMITS, FEEDBACK_LIMITS, INVITE_TTL_HOURS, MAX_FRIENDS,
  AdminFeatureKeySchema, AdminRuntimeLimitKeySchema, AdminSettingsSchema, GatewayAppChannelSchema,
  type AdminFeatureKey, type AdminRuntimeLimitKey, type AdminSettings, type AdminSettingsUpdate,
  type AppVersionsOverrides
} from '@vietlearning/contracts/api';
import { eq } from 'drizzle-orm';
import type { GatewayConfig } from '../../config.js';
import { schema, type DbProvider } from '../../db/client.js';
import { EMPTY_APP_VERSIONS, buildAppVersionsAdmin, findInvalidAppVersionUpdate, type AppVersionStore } from '../appVersion/store.js';
import { withAdminAudit, type AdminAuditEntry } from './audit.js';
import { eventsEnabled } from '../social/privateEvents.js';

const CACHE_MS = 15_000;
const LIMIT_FLOORS: Partial<Record<AdminRuntimeLimitKey, number>> = ADMIN_RUNTIME_LIMIT_FLOORS;
const table = schema.adminRuntimeSettings;
type RuntimeValues = Required<AdminSettings['ceilings']>;
export type RuntimeSettingsSnapshot = AdminSettings & { ceilings: RuntimeValues; effective: RuntimeValues };
export type ProviderCapabilities = Omit<NonNullable<AdminSettings['providers']>, 'mailConfigured' | 'googleConfigured'>;

export const AI_FEATURE_KEYS = ['tutor', 'stt', 'tts', 'vision'] as const satisfies readonly AdminFeatureKey[];

/** true chỉ khi chủ app đã tạm tắt ít nhất một tính năng AI (tutor/stt/tts/vision) mà máy chủ đang bật. */
export function isAnyAiPaused(settings: Pick<AdminSettings, 'ceilings' | 'effective'>): boolean {
  return AI_FEATURE_KEYS.some((key) => settings.ceilings[key] && !settings.effective[key]);
}

export function runtimeCeilings(
  config: GatewayConfig,
  live: boolean,
  push: boolean,
  tts = config.TTS_PROVIDER !== 'none' || config.CONTENT_TTS_PROVIDER !== 'none',
  google = Boolean(process.env.GOOGLE_WEB_CLIENT_ID?.trim())
): RuntimeValues {
  const events = eventsEnabled(config);
  return {
    chat: config.CHAT_ENABLED,
    liveCall: live,
    liveVideo: live,
    privateEvents: events,
    friendChallenges: config.CHAT_ENABLED && config.FRIEND_CHALLENGES_ENABLED,
    diligence: config.CHAT_ENABLED && config.DILIGENCE_ENABLED,
    push,
    tutor: true,
    stt: true,
    tts,
    vision: true,
    visionCamera: true,
    visionChatImage: true,
    aiImport: config.CONTENT_AI_IMPORT_ENABLED,
    privateEventSharing: events && config.PRIVATE_EVENT_SHARING_ENABLED,
    tutorCards: true,
    tutorQuiz: true,
    tutorQuickReplies: true,
    messagePush: config.CHAT_ENABLED && push,
    callPush: config.CHAT_ENABLED && push,
    broadcastPush: config.CHAT_ENABLED && push,
    friendCalls: config.CHAT_ENABLED,
    friendVoiceCalls: config.CHAT_ENABLED,
    friendVideoCalls: config.CHAT_ENABLED,
    chatImages: config.CHAT_ENABLED,
    chatVoice: config.CHAT_ENABLED,
    friendSuggestions: config.CHAT_ENABLED,
    friendSearch: config.CHAT_ENABLED,
    googleSignIn: google,
    passwordRegistration: true,
    LIVE_MAX_SESSIONS_PER_DAY: config.LIVE_MAX_SESSIONS_PER_DAY,
    MAX_CHAT_TURNS_PER_DAY: config.MAX_CHAT_TURNS_PER_DAY,
    MAX_LLM_TOKENS_PER_DAY: config.MAX_LLM_TOKENS_PER_DAY,
    MAX_STT_SECONDS_PER_DAY: config.MAX_STT_SECONDS_PER_DAY,
    MAX_TTS_CHARS_PER_DAY: config.MAX_TTS_CHARS_PER_DAY,
    MAX_VISION_PER_DAY: config.MAX_VISION_PER_DAY,
    MAX_FRIENDS,
    INVITE_TTL_HOURS,
    FEEDBACK_PER_DAY: FEEDBACK_LIMITS.perDay,
    FRIEND_SEARCHES_PER_DAY: 1000,
    CHAT_BODY_MAX: CHAT_LIMITS.bodyMax,
    CHAT_PER_CONV_PER_10S: CHAT_LIMITS.perConvPer10s,
    CHAT_PER_USER_PER_MIN: CHAT_LIMITS.perUserPerMin,
    CHAT_PER_USER_PER_DAY: CHAT_LIMITS.perUserPerDay,
    CHAT_IMAGES_PER_DAY: CHAT_LIMITS.imagesPerDay,
    CHAT_VOICE_PER_DAY: CHAT_LIMITS.voicePerDay,
    CHAT_GROUPS_PER_DAY: CHAT_LIMITS.groupsPerDay,
    CHAT_FRIEND_REQUESTS_PER_DAY: CHAT_LIMITS.friendRequestsPerDay,
    CHAT_BAD_HANDLE_LOOKUPS_PER_HOUR: CHAT_LIMITS.badHandleLookupsPerHour,
    CHAT_REPORTS_PER_DAY: CHAT_LIMITS.reportsPerDay,
    CHAT_IMAGE_BYTES: CHAT_LIMITS.imageBytes,
    CHAT_VOICE_BYTES: CHAT_LIMITS.voiceBytes,
    CHAT_VOICE_MS: CHAT_LIMITS.voiceMs,
    CHAT_PAGE_MAX: CHAT_LIMITS.pageMax,
    CHAT_GROUP_TITLE_MAX: CHAT_LIMITS.groupTitleMax,
    CHAT_REPORT_NOTE_MAX: CHAT_LIMITS.reportNoteMax,
    GUEST_QUOTA_FACTOR: config.GUEST_QUOTA_FACTOR,
    MAIL_DAILY_CAP: config.MAIL_DAILY_CAP,
    MAIL_USER_DAILY_CAP: config.MAIL_USER_DAILY_CAP,
    CALL_MAX_PARTICIPANTS: config.CALL_MAX_PARTICIPANTS,
    BROADCAST_MAX_PER_DAY: config.BROADCAST_MAX_PER_DAY,
    GROUP_SOFT_CAP: config.GROUP_SOFT_CAP,
    CHAT_RATE_LIMIT_PER_MINUTE: config.CHAT_RATE_LIMIT_PER_MINUTE,
    FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: config.FRIEND_INVITE_RATE_LIMIT_PER_MINUTE,
    FEEDBACK_IP_PER_HOUR: config.FEEDBACK_IP_PER_HOUR,
    MAIL_RESET_RESERVE_RATIO: config.MAIL_RESET_RESERVE_RATIO,
    AUTH_RATE_LIMIT_PER_MINUTE: config.AUTH_RATE_LIMIT_PER_MINUTE,
    GLOBAL_MAX_TURNS_PER_DAY: config.GLOBAL_MAX_TURNS_PER_DAY,
    GLOBAL_MAX_LLM_TOKENS_PER_DAY: config.GLOBAL_MAX_LLM_TOKENS_PER_DAY,
    GLOBAL_MAX_STT_SECONDS_PER_DAY: config.GLOBAL_MAX_STT_SECONDS_PER_DAY,
    GLOBAL_MAX_VISION_PER_DAY: config.GLOBAL_MAX_VISION_PER_DAY,
    GLOBAL_MAX_LIVE_SECONDS_PER_DAY: config.GLOBAL_MAX_LIVE_SECONDS_PER_DAY,
    LIVE_MAX_CALL_SECONDS: config.LIVE_MAX_CALL_SECONDS,
    LIVE_MAX_SECONDS_PER_DAY: config.LIVE_MAX_SECONDS_PER_DAY
  };
}

function mergeOverrides(currentRaw: unknown, update: AdminSettingsUpdate): Record<string, unknown> {
  const current = AdminSettingsSchema.shape.overrides.parse(currentRaw);
  // Giữ lại khóa do Gateway mới hơn lưu, dù bản này chưa thi hành được.
  const next: Record<string, unknown> = { ...(currentRaw as Record<string, unknown>) };
  for (const key of AdminFeatureKeySchema.options) {
    if (!(key in update)) continue;
    const value = update[key];
    if (value === null) delete next[key];
    else if (value !== undefined) next[key] = value;
  }
  for (const key of AdminRuntimeLimitKeySchema.options) {
    if (!(key in update)) continue;
    const value = update[key];
    if (value === null) delete next[key];
    else if (value !== undefined) next[key] = value;
  }
  if (update.appVersions) {
    const mergedVersions: AppVersionsOverrides = { ...(current.appVersions ?? {}) };
    for (const ch of GatewayAppChannelSchema.options) {
      const patch = update.appVersions[ch];
      if (!patch) continue;
      const mergedChannel = { ...(mergedVersions[ch] ?? {}) };
      if ('minBuild' in patch) {
        if (patch.minBuild === null) delete mergedChannel.minBuild;
        else if (patch.minBuild !== undefined) mergedChannel.minBuild = patch.minBuild;
      }
      if ('notes' in patch) {
        if (patch.notes === null) delete mergedChannel.notes;
        else if (patch.notes !== undefined) mergedChannel.notes = patch.notes;
      }
      if (Object.keys(mergedChannel).length === 0) delete mergedVersions[ch];
      else mergedVersions[ch] = mergedChannel;
    }
    if (Object.keys(mergedVersions).length === 0) delete next.appVersions;
    else next.appVersions = mergedVersions;
  }
  if ('maintenance' in update) {
    if (update.maintenance === null) delete next.maintenance;
    else if (update.maintenance !== undefined) next.maintenance = update.maintenance;
  }
  return next;
}

export class RuntimeSettings {
  private lastGood: RuntimeSettingsSnapshot;
  private expiresAt = 0;
  private pending?: Promise<RuntimeSettingsSnapshot>;

  constructor(
    private readonly db: DbProvider,
    private readonly ceilings: RuntimeValues,
    private readonly warn: () => void,
    private readonly now: () => number = Date.now,
    private readonly appVersions?: AppVersionStore,
    private readonly mailConfigured = false,
    private readonly providerCapabilities: () => ProviderCapabilities = () => ({})
  ) {
    this.lastGood = this.snapshot({});
  }

  private fileVersions() {
    return this.appVersions?.get() ?? EMPTY_APP_VERSIONS;
  }

  private snapshot(raw: unknown): RuntimeSettingsSnapshot {
    const overrides = AdminSettingsSchema.shape.overrides.parse(raw);
    const effective = { ...this.ceilings };
    for (const key of AdminFeatureKeySchema.options) {
      effective[key] = this.ceilings[key] && overrides[key] !== false;
    }
    for (const key of AdminRuntimeLimitKeySchema.options) {
      const floor = LIMIT_FLOORS[key] ?? 0;
      effective[key] = Math.min(this.ceilings[key], Math.max(floor, overrides[key] ?? this.ceilings[key]));
    }
    if (!effective.liveCall) {
      effective.liveVideo = false;
    }
    if (!effective.chat) {
      effective.privateEvents = effective.friendChallenges = effective.diligence = effective.push = false;
      effective.friendCalls = effective.friendVoiceCalls = effective.friendVideoCalls = effective.chatImages = effective.chatVoice = effective.friendSuggestions = effective.friendSearch = false;
    }
    if (!effective.friendCalls) {
      effective.friendVoiceCalls = effective.friendVideoCalls = false;
    } else if (!effective.friendVoiceCalls && !effective.friendVideoCalls) {
      effective.friendCalls = false;
    }
    if (!effective.vision) {
      effective.visionCamera = effective.visionChatImage = false;
    }
    effective.messagePush = effective.push && effective.messagePush;
    effective.callPush = effective.push && effective.friendCalls && effective.callPush;
    effective.broadcastPush = effective.push && effective.broadcastPush;
    if (!effective.tutor) {
      effective.tutorCards = effective.tutorQuiz = effective.tutorQuickReplies = false;
    }
    if (!effective.privateEvents) {
      effective.privateEventSharing = false;
    }
    return {
      ceilings: this.ceilings,
      effective,
      overrides,
      providers: this.providerStatus(),
      appVersions: buildAppVersionsAdmin(this.fileVersions(), overrides.appVersions)
    };
  }

  private providerStatus(): NonNullable<AdminSettings['providers']> {
    return { ...this.providerCapabilities(), mailConfigured: this.mailConfigured, googleConfigured: this.ceilings.googleSignIn };
  }

  private withLiveAppVersions(settings: RuntimeSettingsSnapshot): RuntimeSettingsSnapshot {
    // RuntimeSettings is constructed before all provider instances. Read the
    // final booleans without reordering startup or caching an initial unknown.
    return {
      ...settings,
      providers: this.providerStatus(),
      ...(this.appVersions ? { appVersions: buildAppVersionsAdmin(this.appVersions.get(), settings.overrides.appVersions) } : {})
    };
  }

  /** Đọc đồng bộ bản tốt gần nhất (dùng cho callback đồng bộ của WebSocket hub); hết hạn thì làm mới nền. */
  peek(): RuntimeSettingsSnapshot {
    if (this.expiresAt <= this.now() && !this.pending) void this.read();
    return this.withLiveAppVersions(this.lastGood);
  }

  read(): Promise<RuntimeSettingsSnapshot> {
    if (this.pending) return this.pending;
    if (this.expiresAt > this.now()) return Promise.resolve(this.withLiveAppVersions(this.lastGood));
    const refresh = async (): Promise<RuntimeSettingsSnapshot> => {
      let settings: RuntimeSettingsSnapshot | undefined;
      try {
        const [row] = await (await this.db.get()).select().from(table);
        settings = this.snapshot(row?.overrides ?? {});
      } catch {
        this.warn();
      }
      // A refresh begun before a local write must never repopulate the cache.
      if (this.pending !== pending) return this.read();
      this.pending = undefined;
      if (settings) this.lastGood = settings;
      this.expiresAt = this.now() + CACHE_MS;
      return this.withLiveAppVersions(this.lastGood);
    };
    const pending = Promise.resolve().then(refresh);
    this.pending = pending;
    return pending;
  }

  async enabled(key: AdminFeatureKey): Promise<boolean> {
    return this.ceilings[key] && (await this.read()).effective[key];
  }

  /** Chỉ true khi chủ app đã tạm tắt một năng lực máy chủ đang có; máy chủ chưa cấu hình thì route giữ hành vi cũ. */
  async paused(key: AdminFeatureKey): Promise<boolean> {
    return this.ceilings[key] && !(await this.read()).effective[key];
  }

  invalidKey(update: AdminSettingsUpdate): string | undefined {
    const featureOrLimit = AdminFeatureKeySchema.options.find((key) => update[key] === false && !this.ceilings[key]) ??
      AdminRuntimeLimitKeySchema.options.find((key) => {
        const value = update[key];
        const floor = LIMIT_FLOORS[key] ?? 0;
        return typeof value === 'number' && (value >= this.ceilings[key] || value < floor);
      });
    if (featureOrLimit) return featureOrLimit;
    if (update.appVersions) {
      return findInvalidAppVersionUpdate(this.fileVersions(), update.appVersions);
    }
    return undefined;
  }

  async update(update: AdminSettingsUpdate, entry: AdminAuditEntry): Promise<RuntimeSettingsSnapshot> {
    const result = await withAdminAudit(await this.db.get(), entry, async (tx) => {
      await tx.insert(table).values({ id: 1, overrides: {} }).onConflictDoNothing({ target: table.id });
      const [current] = await tx.select({ overrides: table.overrides }).from(table).where(eq(table.id, 1)).for('update');
      const merged = mergeOverrides(current?.overrides ?? {}, update);
      const [row] = await tx.update(table).set({ overrides: merged }).where(eq(table.id, 1)).returning({ overrides: table.overrides });
      return this.snapshot(row!.overrides);
    });
    this.pending = undefined;
    this.expiresAt = 0;
    this.lastGood = result;
    return this.withLiveAppVersions(result);
  }
}
