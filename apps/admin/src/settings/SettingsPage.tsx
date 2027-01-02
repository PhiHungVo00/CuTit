import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Button } from '@vietlearning/ui';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import {
  AdminFeatureKeySchema,
  AdminRuntimeLimitKeySchema,
  GatewayAppChannelSchema,
  MAINTENANCE_MESSAGE_MAX,
  type AdminFeatureKey,
  type AdminMaintenance,
  type AdminRuntimeLimitKey,
  type AdminSettings,
  type AdminSettingsUpdate,
  type AppVersionsUpdate,
  type GatewayAppChannel
} from '@vietlearning/contracts/api';
import { useI18n, type T } from '../i18n.js';
import { CaseDialog, OpsGlyph } from '../ops.js';
import { errorText } from '../session.js';
import { useUnsavedFlag } from '../unsaved.js';
import {
  CASCADE_HINT,
  FEATURE_TABS,
  KEY_TO_TAB,
  computePauseState,
  normalizeSearch,
  type FeatureGroupDef,
  type FeatureTabId
} from './groups.js';

type I18nKey = Parameters<T>[0];

const FEATURE_KEYS = AdminFeatureKeySchema.options;
const LIMIT_KEYS = AdminRuntimeLimitKeySchema.options;
const CHANNELS = GatewayAppChannelSchema.options;
const POSITIVE_LIMIT_KEYS = new Set<AdminRuntimeLimitKey>([
  'GROUP_SOFT_CAP', 'CHAT_RATE_LIMIT_PER_MINUTE', 'FRIEND_INVITE_RATE_LIMIT_PER_MINUTE',
  'FEEDBACK_IP_PER_HOUR', 'MAX_FRIENDS', 'INVITE_TTL_HOURS', 'CHAT_BODY_MAX',
  'CHAT_IMAGE_BYTES', 'CHAT_IMAGE_MAX_EDGE', 'CHAT_VOICE_BYTES', 'CHAT_VOICE_MS',
  'CHAT_WAVEFORM_MAX', 'CHAT_PAGE_MAX', 'CHAT_GROUP_TITLE_MAX', 'CHAT_REPORT_NOTE_MAX'
]);
const AUTH_RATE_LIMIT_MIN = 10;
const DECIMAL_LIMIT_KEYS = new Set<AdminRuntimeLimitKey>(['GUEST_QUOTA_FACTOR', 'MAIL_RESET_RESERVE_RATIO']);

function settingsErrorText(t: T, e: unknown): string {
  if (e instanceof AdminRequestError && e.kind === 'not-found') return t('settingsUnsupportedServer');
  return errorText(t, e);
}

const FEATURE_LABEL: Record<AdminFeatureKey, I18nKey> = {
  chat: 'feat_chat',
  liveCall: 'feat_liveCall',
  privateEvents: 'feat_privateEvents',
  friendChallenges: 'feat_friendChallenges',
  diligence: 'feat_diligence',
  push: 'feat_push',
  tutor: 'feat_tutor',
  stt: 'feat_stt',
  tts: 'feat_tts',
  vision: 'feat_vision',
  aiImport: 'feat_aiImport',
  privateEventSharing: 'feat_privateEventSharing',
  tutorCards: 'feat_tutorCards',
  tutorQuiz: 'feat_tutorQuiz',
  tutorQuickReplies: 'feat_tutorQuickReplies',
  messagePush: 'feat_messagePush',
  callPush: 'feat_callPush',
  broadcastPush: 'feat_broadcastPush',
  friendCalls: 'feat_friendCalls',
  chatImages: 'feat_chatImages',
  chatVoice: 'feat_chatVoice',
  googleSignIn: 'feat_googleSignIn',
  liveVideo: 'feat_liveVideo',
  friendVoiceCalls: 'feat_friendVoiceCalls',
  friendVideoCalls: 'feat_friendVideoCalls',
  visionCamera: 'feat_visionCamera',
  visionChatImage: 'feat_visionChatImage',
  friendSuggestions: 'feat_friendSuggestions',
  friendSearch: 'feat_friendSearch',
  passwordRegistration: 'feat_passwordRegistration'
};

const LIMIT_LABEL: Record<AdminRuntimeLimitKey, I18nKey> = {
  GLOBAL_MAX_TURNS_PER_DAY: 'settingsLimit_GLOBAL_MAX_TURNS_PER_DAY',
  GLOBAL_MAX_LLM_TOKENS_PER_DAY: 'settingsLimit_GLOBAL_MAX_LLM_TOKENS_PER_DAY',
  GLOBAL_MAX_STT_SECONDS_PER_DAY: 'settingsLimit_GLOBAL_MAX_STT_SECONDS_PER_DAY',
  GLOBAL_MAX_VISION_PER_DAY: 'settingsLimit_GLOBAL_MAX_VISION_PER_DAY',
  GLOBAL_MAX_LIVE_SECONDS_PER_DAY: 'settingsLimit_GLOBAL_MAX_LIVE_SECONDS_PER_DAY',
  LIVE_MAX_CALL_SECONDS: 'settingsLimit_LIVE_MAX_CALL_SECONDS',
  LIVE_MAX_SECONDS_PER_DAY: 'settingsLimit_LIVE_MAX_SECONDS_PER_DAY',
  LIVE_MAX_SESSIONS_PER_DAY: 'settingsLimit_LIVE_MAX_SESSIONS_PER_DAY',
  MAX_CHAT_TURNS_PER_DAY: 'settingsLimit_MAX_CHAT_TURNS_PER_DAY',
  MAX_LLM_TOKENS_PER_DAY: 'settingsLimit_MAX_LLM_TOKENS_PER_DAY',
  MAX_STT_SECONDS_PER_DAY: 'settingsLimit_MAX_STT_SECONDS_PER_DAY',
  MAX_VISION_PER_DAY: 'settingsLimit_MAX_VISION_PER_DAY',
  MAX_FRIENDS: 'settingsLimit_MAX_FRIENDS',
  INVITE_TTL_HOURS: 'settingsLimit_INVITE_TTL_HOURS',
  FEEDBACK_PER_DAY: 'settingsLimit_FEEDBACK_PER_DAY',
  FRIEND_SEARCHES_PER_DAY: 'settingsLimit_FRIEND_SEARCHES_PER_DAY',
  CHAT_BODY_MAX: 'settingsLimit_CHAT_BODY_MAX',
  CHAT_PER_CONV_PER_10S: 'settingsLimit_CHAT_PER_CONV_PER_10S',
  CHAT_PER_USER_PER_MIN: 'settingsLimit_CHAT_PER_USER_PER_MIN',
  CHAT_PER_USER_PER_DAY: 'settingsLimit_CHAT_PER_USER_PER_DAY',
  CHAT_IMAGES_PER_DAY: 'settingsLimit_CHAT_IMAGES_PER_DAY',
  CHAT_VOICE_PER_DAY: 'settingsLimit_CHAT_VOICE_PER_DAY',
  CHAT_GROUPS_PER_DAY: 'settingsLimit_CHAT_GROUPS_PER_DAY',
  CHAT_FRIEND_REQUESTS_PER_DAY: 'settingsLimit_CHAT_FRIEND_REQUESTS_PER_DAY',
  CHAT_BAD_HANDLE_LOOKUPS_PER_HOUR: 'settingsLimit_CHAT_BAD_HANDLE_LOOKUPS_PER_HOUR',
  CHAT_REPORTS_PER_DAY: 'settingsLimit_CHAT_REPORTS_PER_DAY',
  CHAT_IMAGE_BYTES: 'settingsLimit_CHAT_IMAGE_BYTES',
  CHAT_IMAGE_MAX_EDGE: 'settingsLimit_CHAT_IMAGE_MAX_EDGE',
  CHAT_VOICE_BYTES: 'settingsLimit_CHAT_VOICE_BYTES',
  CHAT_VOICE_MS: 'settingsLimit_CHAT_VOICE_MS',
  CHAT_WAVEFORM_MAX: 'settingsLimit_CHAT_WAVEFORM_MAX',
  CHAT_PAGE_MAX: 'settingsLimit_CHAT_PAGE_MAX',
  CHAT_GROUP_TITLE_MAX: 'settingsLimit_CHAT_GROUP_TITLE_MAX',
  CHAT_REPORT_NOTE_MAX: 'settingsLimit_CHAT_REPORT_NOTE_MAX',
  MAX_TTS_CHARS_PER_DAY: 'settingsLimit_MAX_TTS_CHARS_PER_DAY',
  GUEST_QUOTA_FACTOR: 'settingsLimit_GUEST_QUOTA_FACTOR',
  MAIL_DAILY_CAP: 'settingsLimit_MAIL_DAILY_CAP',
  MAIL_USER_DAILY_CAP: 'settingsLimit_MAIL_USER_DAILY_CAP',
  CALL_MAX_PARTICIPANTS: 'settingsLimit_CALL_MAX_PARTICIPANTS',
  BROADCAST_MAX_PER_DAY: 'settingsLimit_BROADCAST_MAX_PER_DAY',
  GROUP_SOFT_CAP: 'settingsLimit_GROUP_SOFT_CAP',
  CHAT_RATE_LIMIT_PER_MINUTE: 'settingsLimit_CHAT_RATE_LIMIT_PER_MINUTE',
  FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: 'settingsLimit_FRIEND_INVITE_RATE_LIMIT_PER_MINUTE',
  FEEDBACK_IP_PER_HOUR: 'settingsLimit_FEEDBACK_IP_PER_HOUR',
  MAIL_RESET_RESERVE_RATIO: 'settingsLimit_MAIL_RESET_RESERVE_RATIO',
  AUTH_RATE_LIMIT_PER_MINUTE: 'settingsLimit_AUTH_RATE_LIMIT_PER_MINUTE'
};

const PROVIDER_LABELS: ReadonlyArray<[keyof NonNullable<AdminSettings['providers']>, I18nKey]> = [
  ['mailConfigured', 'settingsMailProvider'], ['googleConfigured', 'settingsGoogleProvider'],
  ['tutorConfigured', 'settingsTutorProvider'], ['visionConfigured', 'settingsVisionProvider'],
  ['sttConfigured', 'settingsSttProvider'], ['sttConsent4Configured', 'settingsSttConsent4Provider'],
  ['learnerTtsConfigured', 'settingsLearnerTtsProvider'], ['contentTtsConfigured', 'settingsContentTtsProvider'],
  ['liveConfigured', 'settingsLiveProvider'], ['pushConfigured', 'settingsPushProvider'],
  ['turnConfigured', 'settingsTurnProvider'], ['aiImportConfigured', 'settingsAiImportProvider']
];

const CHANNEL_LABEL: Record<GatewayAppChannel, I18nKey> = {
  web: 'channel_web',
  play: 'channel_play',
  apk: 'channel_apk',
  rn: 'channel_rn'
};

type FeatureDraft = Record<AdminFeatureKey, boolean>;
type LimitDraft = Record<AdminRuntimeLimitKey, string>;
type ChannelDraft = { minBuild: string; notesVi: string; notesEn: string };
type AppVersionDraft = Record<GatewayAppChannel, ChannelDraft>;
type ChannelError = { minBuild?: string; notes?: string };
type MaintenanceDraft = { enabled: boolean; vi: string; en: string; startsAt: string; endsAt: string };

type SplitGroup = {
  def: FeatureGroupDef;
  activeParent?: AdminFeatureKey;
  activeChildren: AdminFeatureKey[];
  activeLimits: AdminRuntimeLimitKey[];
  lockedFeatures: AdminFeatureKey[];
  lockedLimits: AdminRuntimeLimitKey[];
};

function isoToLocalInput(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localInputToIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function draftFrom(data: AdminSettings): {
  features: FeatureDraft;
  limits: LimitDraft;
  appVersions: AppVersionDraft;
  maintenance: MaintenanceDraft;
} {
  const features = {} as FeatureDraft;
  for (const key of FEATURE_KEYS) {
    features[key] = data.ceilings[key] === true && data.overrides[key] !== false;
  }
  const limits = {} as LimitDraft;
  for (const key of LIMIT_KEYS) {
    const val = data.overrides[key];
    limits[key] = val === undefined ? '' : String(val);
  }
  const appVersions = {} as AppVersionDraft;
  for (const ch of CHANNELS) {
    const over = data.appVersions.overrides[ch];
    appVersions[ch] = {
      minBuild: over?.minBuild === undefined ? '' : String(over.minBuild),
      notesVi: over?.notes?.vi ?? '',
      notesEn: over?.notes?.en ?? ''
    };
  }
  const m = data.overrides.maintenance;
  const maintenance: MaintenanceDraft = {
    enabled: m?.enabled ?? false,
    vi: m?.vi ?? '',
    en: m?.en ?? '',
    startsAt: isoToLocalInput(m?.startsAt),
    endsAt: isoToLocalInput(m?.endsAt)
  };
  return { features, limits, appVersions, maintenance };
}

function splitGroup(def: FeatureGroupDef, ceilings: AdminSettings['ceilings'], query: string, t: T): SplitGroup {
  const matchFeature = (key: AdminFeatureKey) => {
    if (!query) return true;
    return normalizeSearch(t(FEATURE_LABEL[key])).includes(query) || key.toLowerCase().includes(query);
  };
  const matchLimit = (key: AdminRuntimeLimitKey) => {
    if (!query) return true;
    return normalizeSearch(t(LIMIT_LABEL[key])).includes(query) || key.toLowerCase().includes(query);
  };

  const presentChildren = def.children.filter((k) => ceilings[k] !== undefined);
  const presentLimits = def.limits.filter((k) => ceilings[k] !== undefined);
  const parentCeiling = def.parent ? ceilings[def.parent] : undefined;
  const parentMatched = Boolean(def.parent && parentCeiling !== undefined && matchFeature(def.parent));

  const includeFeature = (k: AdminFeatureKey) => !query || parentMatched || matchFeature(k);
  const includeLimit = (k: AdminRuntimeLimitKey) => !query || parentMatched || matchLimit(k);

  const visibleChildren = presentChildren.filter(includeFeature);
  const visibleLimits = presentLimits.filter(includeLimit);
  const hasVisibleChildOrLimit = visibleChildren.length > 0 || visibleLimits.length > 0;

  if (def.parent && parentCeiling === false) {
    const activeChildren = visibleChildren.filter((k) => ceilings[k] === true);
    const lockedChildren = visibleChildren.filter((k) => ceilings[k] === false);
    const includeLockedParent = !query || parentMatched || lockedChildren.length > 0 || visibleLimits.length > 0;
    return {
      def,
      activeChildren,
      activeLimits: [],
      lockedFeatures: includeLockedParent ? [def.parent, ...lockedChildren] : [],
      lockedLimits: visibleLimits
    };
  }

  const activeParent =
    def.parent && parentCeiling === true && (!query || parentMatched || hasVisibleChildOrLimit)
      ? def.parent
      : undefined;

  return {
    def,
    activeParent,
    activeChildren: visibleChildren.filter((k) => ceilings[k] === true),
    activeLimits: visibleLimits,
    lockedFeatures: visibleChildren.filter((k) => ceilings[k] === false),
    lockedLimits: []
  };
}

export type SettingsSection = 'all' | 'features' | 'maintenance';

/** Bật/tắt tạm thời từng tính năng, đặt trần hạn mức, bảo trì và ép cập nhật app (chỉ chủ app). */
export function SettingsPage({ client, section = 'all' }: { client: AdminClient; section?: SettingsSection }) {
  const showFeatures = section === 'all' || section === 'features';
  const showMaintenance = section === 'all' || section === 'maintenance';
  const { lang, t } = useI18n();
  const confirmTitleId = useId();
  const tabStatusIdPrefix = useId();
  const [data, setData] = useState<AdminSettings | null>(null);
  const [features, setFeatures] = useState<FeatureDraft | null>(null);
  const [limits, setLimits] = useState<LimitDraft | null>(null);
  const [appDraft, setAppDraft] = useState<AppVersionDraft | null>(null);
  const [maintenanceDraft, setMaintenanceDraft] = useState<MaintenanceDraft | null>(null);
  const [activeTab, setActiveTab] = useState<FeatureTabId>('ai');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const seq = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;

  const applySettings = useCallback((next: AdminSettings) => {
    const d = draftFrom(next);
    setData(next);
    setFeatures(d.features);
    setLimits(d.limits);
    setAppDraft(d.appVersions);
    setMaintenanceDraft(d.maintenance);
  }, []);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    setLoadError(null);
    setSaveError(null);
    setSaved(false);
    try {
      const next = await client.settings();
      if (mine === seq.current) applySettings(next);
    } catch (e) {
      if (mine === seq.current) setLoadError(settingsErrorText(tRef.current, e));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [client, applySettings]);

  useEffect(() => {
    void load();
  }, [load]);

  const fmt = useCallback((n: number) => n.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US'), [lang]);

  const limitErrors = useMemo(() => {
    const out: Partial<Record<AdminRuntimeLimitKey, string>> = {};
    if (!showFeatures || !data || !limits) return out;
    for (const key of LIMIT_KEYS) {
      const max = data.ceilings[key];
      const raw = limits[key].trim();
      if (max === undefined || !raw) continue;
      const num = Number(raw.replace(',', '.'));
      const factor = key === 'GUEST_QUOTA_FACTOR';
      const ratio = key === 'MAIL_RESET_RESERVE_RATIO';
      if (factor && (!/^\d+(?:[.,]\d+)?$/.test(raw) || num > 1)) {
        out[key] = t('settingsFactorBadNumber');
      } else if (ratio && (!/^\d+(?:[.,]\d+)?$/.test(raw) || num > 0.9)) {
        out[key] = t('settingsRatioBadNumber');
      } else if (!factor && !ratio && (!/^\d+$/.test(raw) || !Number.isSafeInteger(num))) {
        out[key] = t(key === 'AUTH_RATE_LIMIT_PER_MINUTE'
          ? 'settingsAuthLimitMinimum'
          : POSITIVE_LIMIT_KEYS.has(key) ? 'settingsPositiveLimitBadNumber' : 'settingsLimitBadNumber');
      } else if (key === 'AUTH_RATE_LIMIT_PER_MINUTE' && num < AUTH_RATE_LIMIT_MIN) {
        out[key] = t('settingsAuthLimitMinimum');
      } else if (POSITIVE_LIMIT_KEYS.has(key) && num < 1) {
        out[key] = t('settingsPositiveLimitBadNumber');
      } else if (key === 'CALL_MAX_PARTICIPANTS' && num < 2) {
        out[key] = t('settingsCallMinimum');
      } else if (num >= max) {
        out[key] = t('settingsLimitTooHigh', { max: fmt(max) });
      }
    }
    return out;
  }, [showFeatures, data, limits, t, fmt]);

  const appErrors = useMemo(() => {
    const out: Partial<Record<GatewayAppChannel, ChannelError>> = {};
    if (!showMaintenance || !data || !appDraft) return out;
    for (const ch of CHANNELS) {
      const file = data.appVersions.file[ch];
      const draft = appDraft[ch];
      const err: ChannelError = {};
      const rawMin = draft.minBuild.trim();
      const vi = draft.notesVi.trim();
      const en = draft.notesEn.trim();
      if (!file) {
        const savedOver = data.appVersions.overrides[ch];
        if (rawMin && rawMin !== (savedOver?.minBuild === undefined ? '' : String(savedOver.minBuild))) {
          err.minBuild = t('settingsAppUnconfigured');
        }
        if ((vi || en) && (vi !== (savedOver?.notes?.vi ?? '') || en !== (savedOver?.notes?.en ?? ''))) {
          err.notes = t('settingsAppUnconfigured');
        }
        if (err.minBuild || err.notes) out[ch] = err;
        continue;
      }
      if (rawMin) {
        if (!/^\d+$/.test(rawMin) || !Number.isSafeInteger(Number(rawMin))) {
          err.minBuild = t('settingsAppMinBuildBadNumber');
        } else {
          const num = Number(rawMin);
          if (num < file.minBuild || num > file.latestBuild) {
            err.minBuild = t('settingsAppMinBuildRange', { min: fmt(file.minBuild), max: fmt(file.latestBuild) });
          }
        }
      }
      if ((vi === '') !== (en === '')) {
        err.notes = t('settingsAppNotesBothRequired');
      } else if (vi.length > 280 || en.length > 280) {
        err.notes = t('settingsAppNotesTooLong');
      }
      if (err.minBuild || err.notes) out[ch] = err;
    }
    return out;
  }, [showMaintenance, data, appDraft, t, fmt]);

  const maintenanceError = useMemo(() => {
    if (!showMaintenance || !maintenanceDraft) return null;
    const vi = maintenanceDraft.vi.trim();
    const en = maintenanceDraft.en.trim();
    const anyFilled = Boolean(vi || en || maintenanceDraft.startsAt || maintenanceDraft.endsAt);
    if (!maintenanceDraft.enabled && !anyFilled) return null;
    if (!vi || !en || !maintenanceDraft.startsAt || !maintenanceDraft.endsAt) {
      return t('settingsMaintenanceRequired');
    }
    if (vi.length > MAINTENANCE_MESSAGE_MAX || en.length > MAINTENANCE_MESSAGE_MAX) {
      return t('settingsMaintenanceTooLong', { max: MAINTENANCE_MESSAGE_MAX });
    }
    const startIso = localInputToIso(maintenanceDraft.startsAt);
    const endIso = localInputToIso(maintenanceDraft.endsAt);
    if (!startIso || !endIso || Date.parse(startIso) >= Date.parse(endIso)) {
      return t('settingsMaintenanceBadRange');
    }
    return null;
  }, [showMaintenance, maintenanceDraft, t]);

  const errorCount =
    Object.keys(limitErrors).length +
    Object.keys(appErrors).length +
    (maintenanceError ? 1 : 0);
  const hasErrors = errorCount > 0;

  const { patch, changes, pausedParents, forcingChannels } = useMemo(() => {
    const nextPatch: AdminSettingsUpdate = {};
    const list: Array<{ key: string; label: string; from: string; to: string }> = [];
    const nextPausedParents: AdminFeatureKey[] = [];
    const nextForcing: string[] = [];
    if (!data || !features || !limits || !appDraft || !maintenanceDraft) {
      return { patch: nextPatch, changes: list, pausedParents: nextPausedParents, forcingChannels: nextForcing };
    }

    if (showFeatures) {
      for (const key of FEATURE_KEYS) {
        if (!data.ceilings[key]) continue;
        const savedOn = data.overrides[key] !== false;
        const nextOn = features[key];
        if (savedOn === nextOn) continue;
        nextPatch[key] = nextOn ? null : false;
        if (!nextOn && CASCADE_HINT[key]) nextPausedParents.push(key);
        list.push({
          key,
          label: t(FEATURE_LABEL[key]),
          from: t(savedOn ? 'settingsFeatureOn' : 'settingsFeatureOff'),
          to: t(nextOn ? 'settingsFeatureOn' : 'settingsFeatureOff')
        });
      }

      for (const key of LIMIT_KEYS) {
        const max = data.ceilings[key];
        if (max === undefined || limitErrors[key]) continue;
        const raw = limits[key].trim();
        const savedVal = data.overrides[key];
        const nextVal = raw === '' ? undefined : Number(raw.replace(',', '.'));
        if (savedVal === nextVal) continue;
        nextPatch[key] = nextVal === undefined ? null : nextVal;
        list.push({
          key,
          label: t(LIMIT_LABEL[key]),
          from: savedVal === undefined ? t('settingsLimitDefaultValue', { max: fmt(max) }) : fmt(savedVal),
          to: nextVal === undefined ? t('settingsLimitDefaultValue', { max: fmt(max) }) : fmt(nextVal)
        });
      }
    }

    if (showMaintenance) {
      const versionPatch: AppVersionsUpdate = {};
      for (const ch of CHANNELS) {
        const chName = t(CHANNEL_LABEL[ch]);
        const file = data.appVersions.file[ch];
        const eff = data.appVersions.effective[ch];
        const savedOver = data.appVersions.overrides[ch];
        const draft = appDraft[ch];
        const chPatch: NonNullable<AppVersionsUpdate[GatewayAppChannel]> = {};

        if (!file || !eff) {
          if (savedOver?.minBuild !== undefined && draft.minBuild.trim() === '') {
            chPatch.minBuild = null;
            list.push({
              key: `appVersions.${ch}.minBuild`,
              label: t('settingsAppMinBuildChangeLabel', { channel: chName }),
              from: fmt(savedOver.minBuild),
              to: t('settingsAppUnconfiguredPlaceholder')
            });
          }
          if (savedOver?.notes !== undefined && draft.notesVi.trim() === '' && draft.notesEn.trim() === '') {
            chPatch.notes = null;
            list.push({
              key: `appVersions.${ch}.notes`,
              label: t('settingsAppNotesChangeLabel', { channel: chName }),
              from: `${savedOver.notes.vi} / ${savedOver.notes.en}`,
              to: t('settingsAppNotesDefaultValue')
            });
          }
          if (Object.keys(chPatch).length > 0) versionPatch[ch] = chPatch;
          continue;
        }

        if (!appErrors[ch]?.minBuild) {
          const rawMin = draft.minBuild.trim();
          const savedMin = savedOver?.minBuild;
          const nextMin = rawMin === '' ? undefined : Number(rawMin);
          if (savedMin !== nextMin) {
            chPatch.minBuild = nextMin === undefined ? null : nextMin;
            const nextEffMin = nextMin === undefined ? file.minBuild : Math.min(file.latestBuild, Math.max(file.minBuild, nextMin));
            if (nextEffMin > eff.minBuild) nextForcing.push(chName);
            list.push({
              key: `appVersions.${ch}.minBuild`,
              label: t('settingsAppMinBuildChangeLabel', { channel: chName }),
              from: savedMin === undefined ? t('settingsAppMinBuildDefaultValue', { min: fmt(file.minBuild) }) : fmt(savedMin),
              to: nextMin === undefined ? t('settingsAppMinBuildDefaultValue', { min: fmt(file.minBuild) }) : fmt(nextMin)
            });
          }
        }

        if (!appErrors[ch]?.notes) {
          const vi = draft.notesVi.trim();
          const en = draft.notesEn.trim();
          const savedNotes = savedOver?.notes;
          const nextNotes = vi && en ? { vi, en } : undefined;
          if (savedNotes?.vi !== nextNotes?.vi || savedNotes?.en !== nextNotes?.en) {
            chPatch.notes = nextNotes === undefined ? null : nextNotes;
            list.push({
              key: `appVersions.${ch}.notes`,
              label: t('settingsAppNotesChangeLabel', { channel: chName }),
              from: savedNotes ? `${savedNotes.vi} / ${savedNotes.en}` : t('settingsAppNotesDefaultValue'),
              to: nextNotes ? `${nextNotes.vi} / ${nextNotes.en}` : t('settingsAppNotesDefaultValue')
            });
          }
        }

        if (Object.keys(chPatch).length > 0) versionPatch[ch] = chPatch;
      }
      if (Object.keys(versionPatch).length > 0) nextPatch.appVersions = versionPatch;

      if (!maintenanceError) {
        const savedM = data.overrides.maintenance;
        const vi = maintenanceDraft.vi.trim();
        const en = maintenanceDraft.en.trim();
        const anyFilled = Boolean(vi || en || maintenanceDraft.startsAt || maintenanceDraft.endsAt);
        const formatM = (m: AdminMaintenance | undefined) => {
          if (!m) return t('settingsMaintenanceDefaultValue');
          const locale = lang === 'vi' ? 'vi-VN' : 'en-US';
          const start = new Date(m.startsAt).toLocaleString(locale);
          const end = new Date(m.endsAt).toLocaleString(locale);
          return t(m.enabled ? 'settingsMaintenanceSummaryOn' : 'settingsMaintenanceSummaryOff', { start, end, vi: m.vi });
        };
        if (!maintenanceDraft.enabled && !anyFilled) {
          if (savedM) {
            nextPatch.maintenance = null;
            list.push({
              key: 'maintenance',
              label: t('settingsMaintenanceChangeLabel'),
              from: formatM(savedM),
              to: t('settingsMaintenanceDefaultValue')
            });
          }
        } else {
          const startsAt =
            savedM && maintenanceDraft.startsAt === isoToLocalInput(savedM.startsAt)
              ? savedM.startsAt
              : localInputToIso(maintenanceDraft.startsAt)!;
          const endsAt =
            savedM && maintenanceDraft.endsAt === isoToLocalInput(savedM.endsAt)
              ? savedM.endsAt
              : localInputToIso(maintenanceDraft.endsAt)!;
          const nextM: AdminMaintenance = { enabled: maintenanceDraft.enabled, vi, en, startsAt, endsAt };
          if (
            !savedM ||
            savedM.enabled !== nextM.enabled ||
            savedM.vi !== nextM.vi ||
            savedM.en !== nextM.en ||
            savedM.startsAt !== nextM.startsAt ||
            savedM.endsAt !== nextM.endsAt
          ) {
            nextPatch.maintenance = nextM;
            list.push({
              key: 'maintenance',
              label: t('settingsMaintenanceChangeLabel'),
              from: formatM(savedM),
              to: formatM(nextM)
            });
          }
        }
      }
    }

    return { patch: nextPatch, changes: list, pausedParents: nextPausedParents, forcingChannels: nextForcing };
  }, [showFeatures, showMaintenance, data, features, limits, appDraft, maintenanceDraft, limitErrors, appErrors, maintenanceError, t, fmt, lang]);

  const tabChangeCounts = useMemo(() => {
    const counts: Record<FeatureTabId, number> = { ai: 0, social: 0, calls: 0, accounts: 0 };
    for (const c of changes) {
      const tab = KEY_TO_TAB[c.key];
      if (tab) counts[tab]++;
    }
    return counts;
  }, [changes]);

  const tabErrorCounts = useMemo(() => {
    const counts: Record<FeatureTabId, number> = { ai: 0, social: 0, calls: 0, accounts: 0 };
    for (const key of Object.keys(limitErrors)) {
      const tab = KEY_TO_TAB[key];
      if (tab) counts[tab]++;
    }
    return counts;
  }, [limitErrors]);

  const hasChanges = changes.length > 0;
  useUnsavedFlag(hasChanges, 'settings');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!hasChanges || hasErrors || saving) return;
    setSaveError(null);
    setSaved(false);
    setConfirmOpen(true);
  };

  const confirmSave = async () => {
    if (!hasChanges || hasErrors || saving) return;
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      const updated = await client.updateSettings(patch);
      applySettings(updated);
      setConfirmOpen(false);
      setSaved(true);
    } catch (e) {
      // Giữ nguyên mọi giá trị đang nhập để chủ app kiểm tra và thử lại
      setConfirmOpen(false);
      setSaveError(settingsErrorText(tRef.current, e));
    } finally {
      setSaving(false);
    }
  };

  const resetDraft = () => {
    if (!data) return;
    const d = draftFrom(data);
    setFeatures(d.features);
    setLimits(d.limits);
    setAppDraft(d.appVersions);
    setMaintenanceDraft(d.maintenance);
    setSaveError(null);
    setSaved(false);
  };

  const changeMaintenance = <K extends keyof MaintenanceDraft>(field: K, value: MaintenanceDraft[K]) => {
    setMaintenanceDraft((prev) => (prev ? { ...prev, [field]: value } : prev));
    setSaveError(null);
    setSaved(false);
  };

  const clearMaintenance = () => {
    setMaintenanceDraft({ enabled: false, vi: '', en: '', startsAt: '', endsAt: '' });
    setSaveError(null);
    setSaved(false);
  };

  const toggleFeature = (key: AdminFeatureKey, checked: boolean) => {
    setFeatures((prev) => (prev ? { ...prev, [key]: checked } : prev));
    setSaveError(null);
    setSaved(false);
  };

  const changeLimit = (key: AdminRuntimeLimitKey, value: string) => {
    setLimits((prev) => (prev ? { ...prev, [key]: value } : prev));
    setSaveError(null);
    setSaved(false);
  };

  const changeChannel = (ch: GatewayAppChannel, field: keyof ChannelDraft, value: string) => {
    setAppDraft((prev) => (prev ? { ...prev, [ch]: { ...prev[ch], [field]: value } } : prev));
    setSaveError(null);
    setSaved(false);
  };

  const clearChannelNotes = (ch: GatewayAppChannel) => {
    setAppDraft((prev) => (prev ? { ...prev, [ch]: { ...prev[ch], notesVi: '', notesEn: '' } } : prev));
    setSaveError(null);
    setSaved(false);
  };

  const renderFeatureRow = (key: AdminFeatureKey, isChild = false) => {
    if (!data || !features) return null;
    const serverOn = data.ceilings[key];
    if (serverOn === undefined) return null;
    const on = serverOn && features[key];
    const id = `setting-feat-${key}`;
    const descId = `${id}-desc`;
    const pause = computePauseState(key, data, features);
    const cascadeKey = serverOn && !pause.pausedByParent && (
      key === 'chat' ||
      key === 'tutor' ||
      key === 'liveCall' ||
      key === 'vision' ||
      (key === 'privateEvents' && data.ceilings.chat === true && features.chat) ||
      (key === 'push' && data.ceilings.chat === true && features.chat) ||
      (key === 'friendCalls' && data.ceilings.chat === true && features.chat)
    ) ? CASCADE_HINT[key] : undefined;

    const noteText = !serverOn
      ? t('settingsServerOffHint')
      : pause.reasonKey
        ? t(pause.reasonKey)
        : cascadeKey
          ? t(cascadeKey)
          : undefined;

    const chipLabel = !serverOn
      ? t('settingsServerOff')
      : pause.pausedByParent || pause.friendCallsBothOff
        ? t('settingsPausedChip')
        : t(on ? 'settingsFeatureOn' : 'settingsFeatureOff');
    const chipActive = serverOn && on && !pause.pausedByParent && !pause.friendCallsBothOff;

    return (
      <li key={key} className={isChild ? 'settings-row settings-row-child' : 'settings-row settings-row-parent'}>
        <div className="settings-row-copy">
          <label htmlFor={id} className="settings-row-label">{t(FEATURE_LABEL[key])}</label>
          {noteText ? <p id={descId} className="small muted">{noteText}</p> : null}
        </div>
        <div className="settings-switch-control">
          <span className={chipActive ? 'chip st-done' : 'chip'}>{chipLabel}</span>
          <input
            id={id}
            type="checkbox"
            role="switch"
            className="settings-switch"
            checked={on}
            disabled={!serverOn || saving}
            aria-describedby={noteText ? descId : undefined}
            onChange={(e) => toggleFeature(key, e.target.checked)}
          />
        </div>
      </li>
    );
  };

  const renderLimitRow = (key: AdminRuntimeLimitKey) => {
    if (!data || !limits) return null;
    const max = data.ceilings[key];
    if (max === undefined) return null;
    const val = limits[key];
    const err = limitErrors[key];
    const id = `setting-limit-${key}`;
    const hintId = `${id}-hint`;
    const errId = `${id}-err`;
    const min = key === 'CALL_MAX_PARTICIPANTS' ? 2 : key === 'AUTH_RATE_LIMIT_PER_MINUTE' ? AUTH_RATE_LIMIT_MIN : POSITIVE_LIMIT_KEYS.has(key) ? 1 : 0;
    const locked = max <= min && val.trim() === '';

    return (
      <li key={key} className="settings-row settings-row-limit">
        <div className="settings-row-copy">
          <label htmlFor={id} className="settings-row-label">{t(LIMIT_LABEL[key])}</label>
          <p id={hintId} className="small muted">
            {max === 0 ? t('settingsLimitZeroHint') : t('settingsLimitMaxHint', { max: fmt(max) })}
          </p>
          {err ? <p id={errId} className="content-field-error">{err}</p> : null}
        </div>
        <input
          id={id}
          type="text"
          inputMode={DECIMAL_LIMIT_KEYS.has(key) ? 'decimal' : 'numeric'}
          autoComplete="off"
          className="settings-limit-input"
          value={val}
          disabled={locked || saving}
          placeholder={t('settingsLimitPlaceholder', { max: fmt(max) })}
          aria-invalid={Boolean(err) || undefined}
          aria-describedby={err ? `${hintId} ${errId}` : hintId}
          onChange={(e) => changeLimit(key, e.target.value)}
        />
      </li>
    );
  };

  const normalizedQuery = normalizeSearch(search);
  const isSearching = normalizedQuery.length > 0;

  const visibleTabs = useMemo(() => {
    if (!showFeatures || !data) return [];
    const targetTabs = isSearching ? FEATURE_TABS : FEATURE_TABS.filter((tab) => tab.id === activeTab);
    return targetTabs.map((tab) => {
      const groups = tab.groups.map((def) => splitGroup(def, data.ceilings, normalizedQuery, t));
      const activeGroups = groups.filter((g) => g.activeParent || g.activeChildren.length > 0 || g.activeLimits.length > 0 || (!isSearching && Boolean(g.def.noteKey)));
      const lockedFeatures = groups.flatMap((g) => g.lockedFeatures);
      const lockedLimits = groups.flatMap((g) => g.lockedLimits);
      return { tab, activeGroups, lockedFeatures, lockedLimits };
    }).filter((entry) => !isSearching || entry.activeGroups.length > 0 || entry.lockedFeatures.length > 0 || entry.lockedLimits.length > 0);
  }, [showFeatures, data, isSearching, activeTab, normalizedQuery, t]);

  const saveLabel = changes.length === 1
    ? t('settingsSaveOne')
    : changes.length > 1
      ? t('settingsSaveCount', { n: changes.length })
      : t('settingsSave');

  const cascadeWarnings = useMemo(() => {
    const keys = pausedParents
      .filter((k) => !(k !== 'chat' && pausedParents.includes('chat') && (k === 'privateEvents' || k === 'push' || k === 'friendCalls')))
      .map((k) => CASCADE_HINT[k])
      .filter((k): k is I18nKey => Boolean(k));
    return [...new Set(keys)];
  }, [pausedParents]);

  const renderGroupCard = (group: SplitGroup) => {
    const { def, activeParent, activeChildren, activeLimits } = group;
    const hasHeading = !activeParent && def.titleKey;
    return (
      <div key={def.id} className="settings-tree-group">
        {hasHeading ? <h4 className="settings-group-title">{t(def.titleKey!)}</h4> : null}
        {def.noteKey ? <p className="muted small settings-group-note">{t(def.noteKey)}</p> : null}
        {(activeParent || activeChildren.length > 0) ? (
          <ul className="settings-list">
            {activeParent ? renderFeatureRow(activeParent, false) : null}
            {!activeParent ? activeChildren.map((key) => renderFeatureRow(key, false)) : null}
          </ul>
        ) : null}
        {activeLimits.length > 0 ? (
          <ul className={activeParent ? 'settings-list settings-nested-limits' : 'settings-list'}>
            {activeLimits.map((key) => renderLimitRow(key))}
          </ul>
        ) : null}
        {activeParent && activeChildren.length > 0 ? (
          <ul className="settings-list settings-nested-children">
            {activeChildren.map((key) => renderFeatureRow(key, true))}
          </ul>
        ) : null}
      </div>
    );
  };

  return (
    <section aria-labelledby="settings-h" className="ops-panel settings-panel">
      {section === 'all' ? (
        <header className="ops-panel-title">
          <div>
            <p className="eyebrow">{t('panelSettingsEyebrow')}</p>
            <h2 id="settings-h">{t('settingsTitle')}</h2>
          </div>
          <Button variant="secondary" disabled={loading || saving} onClick={() => void load()}>{t('settingsRefresh')}</Button>
        </header>
      ) : (
        <>
          <h2 id="settings-h" className="sr-only">
            {section === 'features' ? t('settingsTabFeaturesTitle') : t('settingsTabMaintenanceTitle')}
          </h2>
          <header className="ops-panel-actions">
            <Button variant="secondary" disabled={loading || saving} onClick={() => void load()}>{t('settingsRefresh')}</Button>
          </header>
        </>
      )}

      {loadError ? (
        <div role="alert" className="error">
          {loadError} <button type="button" className="linklike" onClick={() => void load()}>{t('retry')}</button>
        </div>
      ) : null}

      {loading ? <p role="status" className="muted">{t('loading')}</p> : null}

      {!loading && !loadError && !data ? <p className="muted">{t('settingsEmpty')}</p> : null}

      {data && features && limits && appDraft && maintenanceDraft ? (
        <form onSubmit={handleSubmit} noValidate className="settings-form">
          {showFeatures ? (
            <section className="settings-features-wrap" aria-label={t('settingsFeaturesTitle')}>
              <div className="settings-toolbar">
                <div className="ops-subtabs settings-filter-tabs" role="tablist" aria-label={t('settingsFilterTabsLabel')}>
                  {FEATURE_TABS.map((tab) => {
                    const selected = !isSearching && activeTab === tab.id;
                    const dirtyCount = tabChangeCounts[tab.id];
                    const errCount = tabErrorCounts[tab.id];
                    const statusId = errCount > 0 || dirtyCount > 0 ? `${tabStatusIdPrefix}-${tab.id}` : undefined;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        aria-describedby={statusId}
                        onClick={() => {
                          setActiveTab(tab.id);
                          setSearch('');
                        }}
                      >
                        <span>{t(tab.labelKey)}</span>
                        {errCount > 0 ? (
                          <span className="settings-tab-dot is-error" aria-hidden="true">{errCount}</span>
                        ) : dirtyCount > 0 ? (
                          <span className="settings-tab-dot" aria-hidden="true">{dirtyCount}</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                {FEATURE_TABS.map((tab) => {
                  const dirtyCount = tabChangeCounts[tab.id];
                  const errCount = tabErrorCounts[tab.id];
                  if (errCount === 0 && dirtyCount === 0) return null;
                  return (
                    <span key={tab.id} id={`${tabStatusIdPrefix}-${tab.id}`} className="sr-only">
                      {errCount > 0 ? t('settingsErrorSummary', { n: errCount }) : t('settingsDirtySummary', { n: dirtyCount })}
                    </span>
                  );
                })}
                <div className="settings-search-box">
                  <label htmlFor="settings-search" className="sr-only">{t('settingsSearchLabel')}</label>
                  <input
                    id="settings-search"
                    type="search"
                    value={search}
                    placeholder={t('settingsSearchPlaceholder')}
                    aria-label={t('settingsSearchLabel')}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {search && visibleTabs.length > 0 ? (
                    <button type="button" className="linklike settings-search-clear" onClick={() => setSearch('')}>
                      {t('settingsSearchClear')}
                    </button>
                  ) : null}
                </div>
              </div>

              {visibleTabs.length === 0 ? (
                <div className="content-empty">
                  <p className="muted">{t('settingsSearchEmpty')}</p>
                  <Button type="button" variant="secondary" onClick={() => setSearch('')}>{t('settingsSearchClear')}</Button>
                </div>
              ) : (
                <div className="settings-tab-panels">
                  {visibleTabs.map(({ tab, activeGroups, lockedFeatures, lockedLimits }) => (
                    <div
                      key={tab.id}
                      role={isSearching ? undefined : 'tabpanel'}
                      aria-label={t(tab.labelKey)}
                      className="settings-tab-panel"
                    >
                      {isSearching ? (
                        <h3 className="settings-search-tab-title">{t(tab.labelKey)}</h3>
                      ) : null}
                      {activeGroups.length > 0 ? (
                        <div className="ops-block settings-group-card">
                          <h3><OpsGlyph name="sliders" />{t(tab.labelKey)}</h3>
                          <p className="muted small settings-hint">{t('settingsLimitsHint')}</p>
                          <div className="settings-groups-stack">
                            {activeGroups.map((group) => renderGroupCard(group))}
                          </div>
                        </div>
                      ) : null}
                      {(lockedFeatures.length > 0 || lockedLimits.length > 0) ? (
                        <details className="ops-block settings-locked-group" open={isSearching ? true : undefined}>
                          <summary>
                            <span>{t('settingsLockedSummary', { n: lockedFeatures.length })}</span>
                          </summary>
                          <p className="muted small settings-hint">{t('settingsLockedHint')}</p>
                          <ul className="settings-list">
                            {lockedFeatures.map((key) => renderFeatureRow(key, false))}
                            {lockedLimits.map((key) => renderLimitRow(key))}
                          </ul>
                        </details>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : null}

          {showMaintenance ? (
            <div className="metrics-grid settings-maintenance-grid">
              <section className="ops-block metrics-wide" aria-labelledby="settings-providers-h">
                <h3 id="settings-providers-h">{t('settingsProviderStatus')}</h3>
                <p className="muted small settings-hint">{t('settingsProviderHint')}</p>
                <ul className="settings-list">
                  {PROVIDER_LABELS.map(([key, label]) => {
                    const configured = data.providers?.[key];
                    return (
                      <li key={key} className="settings-row">
                        <span>{t(label)}</span>
                        <span className={configured === true ? 'chip st-done' : 'chip'}>
                          {t(configured === true ? 'settingsProviderReady' : configured === false ? 'settingsProviderNotReady' : 'settingsProviderUnknown')}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>

              <section className="ops-block metrics-wide" aria-labelledby="settings-maintenance-h">
                <h3 id="settings-maintenance-h"><OpsGlyph name="calendar" />{t('settingsMaintenanceTitle')}</h3>
                <p className="muted small settings-hint">{t('settingsMaintenanceHint')}</p>
                <div className="settings-appver-grid">
                  <div className="settings-appver-card">
                    <div className="settings-row">
                      <div className="settings-row-copy">
                        <label htmlFor="setting-maint-enabled" className="settings-row-label">{t('settingsMaintenanceEnabledLabel')}</label>
                      </div>
                      <div className="settings-switch-control">
                        <span className={maintenanceDraft.enabled ? 'chip st-done' : 'chip'}>
                          {t(maintenanceDraft.enabled ? 'settingsFeatureOn' : 'settingsFeatureOff')}
                        </span>
                        <input
                          id="setting-maint-enabled"
                          type="checkbox"
                          role="switch"
                          className="settings-switch"
                          checked={maintenanceDraft.enabled}
                          disabled={saving}
                          aria-invalid={Boolean(maintenanceError) || undefined}
                          aria-describedby={maintenanceError ? 'setting-maint-err' : undefined}
                          onChange={(e) => changeMaintenance('enabled', e.target.checked)}
                        />
                      </div>
                    </div>
                    <div className="settings-appver-notes">
                      <div>
                        <label htmlFor="setting-maint-vi">
                          <span>{t('settingsMaintenanceViLabel')}</span>
                          <textarea
                            id="setting-maint-vi"
                            rows={2}
                            maxLength={MAINTENANCE_MESSAGE_MAX}
                            disabled={saving}
                            value={maintenanceDraft.vi}
                            placeholder={t('settingsMaintenancePlaceholder')}
                            aria-invalid={Boolean(maintenanceError) || undefined}
                            aria-describedby={maintenanceError ? 'setting-maint-vi-count setting-maint-err' : 'setting-maint-vi-count'}
                            onChange={(e) => changeMaintenance('vi', e.target.value)}
                          />
                        </label>
                        <p id="setting-maint-vi-count" className="small muted">{t('settingsMaintenanceCharCount', { n: maintenanceDraft.vi.length, max: MAINTENANCE_MESSAGE_MAX })}</p>
                      </div>
                      <div>
                        <label htmlFor="setting-maint-en">
                          <span>{t('settingsMaintenanceEnLabel')}</span>
                          <textarea
                            id="setting-maint-en"
                            rows={2}
                            maxLength={MAINTENANCE_MESSAGE_MAX}
                            disabled={saving}
                            value={maintenanceDraft.en}
                            placeholder={t('settingsMaintenancePlaceholder')}
                            aria-invalid={Boolean(maintenanceError) || undefined}
                            aria-describedby={maintenanceError ? 'setting-maint-en-count setting-maint-err' : 'setting-maint-en-count'}
                            onChange={(e) => changeMaintenance('en', e.target.value)}
                          />
                        </label>
                        <p id="setting-maint-en-count" className="small muted">{t('settingsMaintenanceCharCount', { n: maintenanceDraft.en.length, max: MAINTENANCE_MESSAGE_MAX })}</p>
                      </div>
                    </div>
                    <div className="settings-appver-notes">
                      <label htmlFor="setting-maint-start">
                        <span>{t('settingsMaintenanceStartLabel')}</span>
                        <input
                          id="setting-maint-start"
                          type="datetime-local"
                          disabled={saving}
                          value={maintenanceDraft.startsAt}
                          aria-invalid={Boolean(maintenanceError) || undefined}
                          aria-describedby={maintenanceError ? 'setting-maint-err' : undefined}
                          onChange={(e) => changeMaintenance('startsAt', e.target.value)}
                        />
                      </label>
                      <label htmlFor="setting-maint-end">
                        <span>{t('settingsMaintenanceEndLabel')}</span>
                        <input
                          id="setting-maint-end"
                          type="datetime-local"
                          disabled={saving}
                          value={maintenanceDraft.endsAt}
                          aria-invalid={Boolean(maintenanceError) || undefined}
                          aria-describedby={maintenanceError ? 'setting-maint-err' : undefined}
                          onChange={(e) => changeMaintenance('endsAt', e.target.value)}
                        />
                      </label>
                    </div>
                    {maintenanceError ? <p id="setting-maint-err" className="content-field-error">{maintenanceError}</p> : null}
                    {maintenanceDraft.enabled || maintenanceDraft.vi || maintenanceDraft.en || maintenanceDraft.startsAt || maintenanceDraft.endsAt || data.overrides.maintenance ? (
                      <button type="button" className="linklike settings-clear-notes" disabled={saving} onClick={clearMaintenance}>
                        {t('settingsMaintenanceClear')}
                      </button>
                    ) : null}
                  </div>
                </div>
              </section>

              <section className="ops-block metrics-wide" aria-labelledby="settings-appver-h">
                <h3 id="settings-appver-h"><OpsGlyph name="stamp" />{t('settingsAppVersionsTitle')}</h3>
                <p className="muted small settings-hint">{t('settingsAppVersionsHint')}</p>
                <div className="settings-appver-grid">
                  {CHANNELS.map((ch) => {
                    const chName = t(CHANNEL_LABEL[ch]);
                    const file = data.appVersions.file[ch];
                    const eff = data.appVersions.effective[ch];
                    const savedOver = data.appVersions.overrides[ch];
                    const draft = appDraft[ch];
                    const err = appErrors[ch];
                    const minId = `setting-app-${ch}-min`;
                    const minHintId = `${minId}-hint`;
                    const minErrId = `${minId}-err`;
                    const viId = `setting-app-${ch}-vi`;
                    const enId = `setting-app-${ch}-en`;
                    const notesErrId = `setting-app-${ch}-notes-err`;
                    const configured = Boolean(file && eff);
                    const canRaise = Boolean(file && file.latestBuild > file.minBuild);
                    const minLocked = !canRaise && savedOver?.minBuild === undefined;
                    const notesLocked = !configured && savedOver?.notes === undefined;
                    const rawMin = draft.minBuild.trim();
                    const parsedMin = !err?.minBuild && rawMin !== '' ? Number(rawMin) : undefined;
                    const immediate = Boolean(file && parsedMin !== undefined && parsedMin > file.minBuild);
                    const hasNotesDraft = draft.notesVi.trim() !== '' || draft.notesEn.trim() !== '';

                    return (
                      <fieldset key={ch} className="settings-appver-card">
                        <legend className="settings-appver-legend">{chName}</legend>
                        <p className="small muted settings-appver-summary">
                          {file && eff
                            ? t('settingsAppSummary', {
                                latest: fmt(file.latestBuild),
                                version: file.latestVersion,
                                fileMin: fmt(file.minBuild),
                                effective: fmt(eff.minBuild)
                              })
                            : t('settingsAppUnconfigured')}
                        </p>

                        <div className="settings-row settings-row-limit">
                          <div className="settings-row-copy">
                            <label htmlFor={minId} className="settings-row-label">{t('settingsAppMinBuildLabel', { channel: chName })}</label>
                            <p id={minHintId} className="small muted">
                              {!file
                                ? t('settingsAppUnconfiguredHint')
                                : canRaise
                                  ? t('settingsAppMinBuildRangeHint', { min: fmt(file.minBuild), max: fmt(file.latestBuild) })
                                  : t('settingsAppNoNewerBuild')}
                            </p>
                            {immediate ? <p className="small settings-warn-text">{t('settingsAppImmediateNote')}</p> : null}
                            {err?.minBuild ? <p id={minErrId} className="content-field-error">{err.minBuild}</p> : null}
                          </div>
                          <input
                            id={minId}
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            className="settings-limit-input"
                            value={draft.minBuild}
                            disabled={minLocked || saving}
                            placeholder={file ? t('settingsAppMinBuildPlaceholder', { min: fmt(file.minBuild) }) : t('settingsAppUnconfiguredPlaceholder')}
                            aria-invalid={Boolean(err?.minBuild) || undefined}
                            aria-describedby={err?.minBuild ? `${minHintId} ${minErrId}` : minHintId}
                            onChange={(e) => changeChannel(ch, 'minBuild', e.target.value)}
                          />
                        </div>

                        <div className="settings-appver-notes">
                          <label htmlFor={viId}>
                            <span>{t('settingsAppNotesViLabel', { channel: chName })}</span>
                            <textarea
                              id={viId}
                              rows={2}
                              maxLength={280}
                              disabled={notesLocked || saving}
                              value={draft.notesVi}
                              placeholder={file ? (file.notes?.vi ?? t('settingsAppNotesPlaceholder')) : t('settingsAppUnconfiguredPlaceholder')}
                              aria-invalid={Boolean(err?.notes) || undefined}
                              aria-describedby={err?.notes ? notesErrId : undefined}
                              onChange={(e) => changeChannel(ch, 'notesVi', e.target.value)}
                            />
                          </label>
                          <label htmlFor={enId}>
                            <span>{t('settingsAppNotesEnLabel', { channel: chName })}</span>
                            <textarea
                              id={enId}
                              rows={2}
                              maxLength={280}
                              disabled={notesLocked || saving}
                              value={draft.notesEn}
                              placeholder={file ? (file.notes?.en ?? t('settingsAppNotesPlaceholder')) : t('settingsAppUnconfiguredPlaceholder')}
                              aria-invalid={Boolean(err?.notes) || undefined}
                              aria-describedby={err?.notes ? notesErrId : undefined}
                              onChange={(e) => changeChannel(ch, 'notesEn', e.target.value)}
                            />
                          </label>
                        </div>
                        {err?.notes ? <p id={notesErrId} className="content-field-error">{err.notes}</p> : null}
                        {hasNotesDraft ? (
                          <button type="button" className="linklike settings-clear-notes" disabled={saving} onClick={() => clearChannelNotes(ch)}>
                            {t('settingsAppNotesClear')}
                          </button>
                        ) : null}
                      </fieldset>
                    );
                  })}
                </div>
              </section>
            </div>
          ) : null}

          {saveError ? <p role="alert" className="error settings-feedback">{saveError}</p> : null}
          {saved ? <p role="status" className="ok settings-feedback">{t('settingsSaved')}</p> : null}

          <div className="settings-sticky-bar">
            <div className="settings-sticky-meta">
              {hasErrors ? (
                <span className="small settings-warn-text">{t('settingsErrorSummary', { n: errorCount })}</span>
              ) : hasChanges ? (
                <span className="small muted">{t('settingsDirtySummary', { n: changes.length })}</span>
              ) : null}
            </div>
            <div className="row gap">
              {hasChanges ? (
                <Button type="button" variant="secondary" disabled={saving} onClick={resetDraft}>{t('settingsReset')}</Button>
              ) : null}
              <Button type="submit" disabled={!hasChanges || hasErrors || saving}>{saveLabel}</Button>
            </div>
          </div>
        </form>
      ) : null}

      <CaseDialog open={confirmOpen} onClose={() => !saving && setConfirmOpen(false)} labelledBy={confirmTitleId} className="release-confirm">
        <h2 id={confirmTitleId}>{t('settingsConfirmTitle')}</h2>
        <p>{t('settingsConfirmHint')}</p>
        {forcingChannels.length > 0 ? (
          <p role="note" className="error settings-confirm-warn">
            {t('settingsForceUpdateWarning', { channels: forcingChannels.join(', ') })}
          </p>
        ) : null}
        <ul className="settings-confirm-list">
          {changes.map((c) => (
            <li key={c.key}>
              <strong>{c.label}</strong>
              <span className="small muted">{t('settingsChangeArrow', { from: c.from, to: c.to })}</span>
            </li>
          ))}
        </ul>
        {cascadeWarnings.map((hintKey) => (
          <p key={hintKey} className="small muted">{t(hintKey)}</p>
        ))}
        <div className="row gap content-actions">
          <Button type="button" variant="secondary" disabled={saving} onClick={() => setConfirmOpen(false)}>{t('settingsCancel')}</Button>
          <Button type="button" disabled={saving} onClick={() => void confirmSave()}>{t('settingsConfirmSave')}</Button>
        </div>
      </CaseDialog>
    </section>
  );
}
