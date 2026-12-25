import {
  AdminFeatureKeySchema, AdminRuntimeLimitKeySchema, AdminSettingsSchema,
  type AdminFeatureKey, type AdminRuntimeLimitKey, type AdminSettings, type AdminSettingsUpdate
} from '@vietlearning/contracts/api';
import { sql } from 'drizzle-orm';
import type { GatewayConfig } from '../../config.js';
import { schema, type DbProvider } from '../../db/client.js';
import { withAdminAudit, type AdminAuditEntry } from './audit.js';
import { eventsEnabled } from '../social/privateEvents.js';

const CACHE_MS = 15_000;
const table = schema.adminRuntimeSettings;

export function runtimeCeilings(config: GatewayConfig, live: boolean, push: boolean): AdminSettings['ceilings'] {
  return {
    chat: config.CHAT_ENABLED,
    liveCall: live,
    privateEvents: eventsEnabled(config),
    friendChallenges: config.CHAT_ENABLED && config.FRIEND_CHALLENGES_ENABLED,
    diligence: config.CHAT_ENABLED && config.DILIGENCE_ENABLED,
    push,
    GLOBAL_MAX_TURNS_PER_DAY: config.GLOBAL_MAX_TURNS_PER_DAY,
    GLOBAL_MAX_LLM_TOKENS_PER_DAY: config.GLOBAL_MAX_LLM_TOKENS_PER_DAY,
    GLOBAL_MAX_STT_SECONDS_PER_DAY: config.GLOBAL_MAX_STT_SECONDS_PER_DAY,
    GLOBAL_MAX_VISION_PER_DAY: config.GLOBAL_MAX_VISION_PER_DAY,
    GLOBAL_MAX_LIVE_SECONDS_PER_DAY: config.GLOBAL_MAX_LIVE_SECONDS_PER_DAY,
    LIVE_MAX_CALL_SECONDS: config.LIVE_MAX_CALL_SECONDS,
    LIVE_MAX_SECONDS_PER_DAY: config.LIVE_MAX_SECONDS_PER_DAY
  };
}

export class RuntimeSettings {
  private lastGood: AdminSettings;
  private expiresAt = 0;
  private pending?: Promise<AdminSettings>;

  constructor(
    private readonly db: DbProvider,
    private readonly ceilings: AdminSettings['ceilings'],
    private readonly warn: () => void,
    private readonly now: () => number = Date.now
  ) {
    this.lastGood = this.snapshot({});
  }

  private snapshot(raw: unknown): AdminSettings {
    const overrides = AdminSettingsSchema.shape.overrides.parse(raw);
    const effective = { ...this.ceilings };
    for (const key of AdminFeatureKeySchema.options) {
      effective[key] = this.ceilings[key] && overrides[key] !== false;
    }
    for (const key of AdminRuntimeLimitKeySchema.options) {
      effective[key] = Math.min(this.ceilings[key], overrides[key] ?? this.ceilings[key]);
    }
    if (!effective.chat) {
      effective.privateEvents = effective.friendChallenges = effective.diligence = effective.push = false;
    }
    return { ceilings: this.ceilings, effective, overrides };
  }

  read(): Promise<AdminSettings> {
    if (this.pending) return this.pending;
    if (this.expiresAt > this.now()) return Promise.resolve(this.lastGood);
    const refresh = async (): Promise<AdminSettings> => {
      let settings: AdminSettings | undefined;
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
      return this.lastGood;
    };
    const pending = Promise.resolve().then(refresh);
    this.pending = pending;
    return pending;
  }

  async enabled(key: AdminFeatureKey): Promise<boolean> {
    return this.ceilings[key] && (await this.read()).effective[key];
  }

  invalidKey(update: AdminSettingsUpdate): AdminFeatureKey | AdminRuntimeLimitKey | undefined {
    return AdminFeatureKeySchema.options.find((key) => update[key] === false && !this.ceilings[key]) ??
      AdminRuntimeLimitKeySchema.options.find((key) => {
        const value = update[key];
        return typeof value === 'number' && value >= this.ceilings[key];
      });
  }

  async update(update: AdminSettingsUpdate, entry: AdminAuditEntry): Promise<AdminSettings> {
    const patch = sql`${JSON.stringify(update)}::jsonb`;
    const result = await withAdminAudit(await this.db.get(), entry, async (tx) => {
      const [row] = await tx.insert(table)
        .values({ id: 1, overrides: sql`jsonb_strip_nulls(${patch})` })
        .onConflictDoUpdate({
          target: table.id,
          set: { overrides: sql`jsonb_strip_nulls(${table.overrides} || ${patch})` }
        })
        .returning({ overrides: table.overrides });
      return this.snapshot(row!.overrides);
    });
    this.pending = undefined;
    this.expiresAt = 0;
    this.lastGood = result;
    return result;
  }
}
