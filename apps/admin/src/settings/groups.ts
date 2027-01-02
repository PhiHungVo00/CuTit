import type { AdminFeatureKey, AdminRuntimeLimitKey, AdminSettings } from '@vietlearning/contracts/api';
import type { T } from '../i18n.js';

type I18nKey = Parameters<T>[0];

export type FeatureTabId = 'ai' | 'social' | 'calls' | 'accounts';

export type FeatureGroupDef = {
  id: string;
  /** Nhãn tiêu đề cho nhóm không có công tắc cha (Chung, Tài khoản, Thư) */
  titleKey?: I18nKey;
  /** Lưu ý cố định của nhóm (vd. thư mã OTP không thể tắt ở đây) */
  noteKey?: I18nKey;
  /** Công tắc cha đứng đầu nhóm */
  parent?: AdminFeatureKey;
  /** Công tắc con thụt dưới công tắc cha (hoặc đứng cùng cấp khi không có parent) */
  children: readonly AdminFeatureKey[];
  /** Ô hạn mức đặt ngay dưới công tắc của nó */
  limits: readonly AdminRuntimeLimitKey[];
};

export type FeatureTabDef = {
  id: FeatureTabId;
  labelKey: I18nKey;
  groups: readonly FeatureGroupDef[];
};

/**
 * Cây 4 thẻ lọc khớp đặc tả docs/superpowers/specs/2027-01-01-quan-tri-gon-menu.md:
 * Các công tắc và hạn mức được đặt cạnh tính năng tương ứng.
 */
export const FEATURE_TABS: readonly FeatureTabDef[] = [
  {
    id: 'ai',
    labelKey: 'settingsTab_ai',
    groups: [
      {
        id: 'ai-general',
        titleKey: 'settingsGroupGeneral',
        children: [],
        limits: ['GUEST_QUOTA_FACTOR'],
      },
      {
        id: 'tutor',
        parent: 'tutor',
        limits: [
          'GLOBAL_MAX_TURNS_PER_DAY',
          'GLOBAL_MAX_LLM_TOKENS_PER_DAY',
          'MAX_CHAT_TURNS_PER_DAY',
          'MAX_LLM_TOKENS_PER_DAY',
        ],
        children: ['tutorCards', 'tutorQuiz', 'tutorQuickReplies'],
      },
      {
        id: 'stt',
        parent: 'stt',
        limits: ['GLOBAL_MAX_STT_SECONDS_PER_DAY', 'MAX_STT_SECONDS_PER_DAY'],
        children: [],
      },
      {
        id: 'tts',
        parent: 'tts',
        limits: ['MAX_TTS_CHARS_PER_DAY'],
        children: [],
      },
      {
        id: 'vision',
        parent: 'vision',
        limits: ['GLOBAL_MAX_VISION_PER_DAY', 'MAX_VISION_PER_DAY'],
        children: ['visionCamera', 'visionChatImage'],
      },
      {
        id: 'aiImport',
        parent: 'aiImport',
        limits: [],
        children: [],
      },
    ],
  },
  {
    id: 'social',
    labelKey: 'settingsTab_social',
    groups: [
      {
        id: 'chat',
        parent: 'chat',
        limits: [
          'CHAT_RATE_LIMIT_PER_MINUTE',
          'FRIEND_INVITE_RATE_LIMIT_PER_MINUTE',
          'GROUP_SOFT_CAP',
          'CHAT_BODY_MAX',
          'CHAT_PER_CONV_PER_10S',
          'CHAT_PER_USER_PER_MIN',
          'CHAT_PER_USER_PER_DAY',
          'CHAT_PAGE_MAX',
          'CHAT_GROUPS_PER_DAY',
          'CHAT_GROUP_TITLE_MAX',
          'CHAT_REPORTS_PER_DAY',
          'CHAT_REPORT_NOTE_MAX',
          'MAX_FRIENDS',
          'INVITE_TTL_HOURS',
          'FRIEND_SEARCHES_PER_DAY',
          'CHAT_FRIEND_REQUESTS_PER_DAY',
          'CHAT_BAD_HANDLE_LOOKUPS_PER_HOUR',
          'CHAT_IMAGES_PER_DAY',
          'CHAT_IMAGE_BYTES',
          'CHAT_IMAGE_MAX_EDGE',
          'CHAT_VOICE_PER_DAY',
          'CHAT_VOICE_BYTES',
          'CHAT_VOICE_MS',
          'CHAT_WAVEFORM_MAX',
        ],
        children: [
          'chatImages',
          'chatVoice',
          'friendSearch',
          'friendSuggestions',
          'friendChallenges',
          'diligence',
        ],
      },
      {
        id: 'privateEvents',
        parent: 'privateEvents',
        limits: [],
        children: ['privateEventSharing'],
      },
    ],
  },
  {
    id: 'calls',
    labelKey: 'settingsTab_calls',
    groups: [
      {
        id: 'liveCall',
        parent: 'liveCall',
        limits: [
          'GLOBAL_MAX_LIVE_SECONDS_PER_DAY',
          'LIVE_MAX_CALL_SECONDS',
          'LIVE_MAX_SECONDS_PER_DAY',
          'LIVE_MAX_SESSIONS_PER_DAY',
        ],
        children: ['liveVideo'],
      },
      {
        id: 'friendCalls',
        parent: 'friendCalls',
        limits: ['CALL_MAX_PARTICIPANTS'],
        children: ['friendVoiceCalls', 'friendVideoCalls'],
      },
    ],
  },
  {
    id: 'accounts',
    labelKey: 'settingsTab_accounts',
    groups: [
      {
        id: 'account',
        titleKey: 'settingsGroupAccount',
        children: ['googleSignIn', 'passwordRegistration'],
        limits: ['AUTH_RATE_LIMIT_PER_MINUTE', 'FEEDBACK_IP_PER_HOUR', 'FEEDBACK_PER_DAY'],
      },
      {
        id: 'mail',
        titleKey: 'settingsGroupMail',
        noteKey: 'settingsMailOtpNote',
        children: [],
        limits: ['MAIL_DAILY_CAP', 'MAIL_USER_DAILY_CAP', 'MAIL_RESET_RESERVE_RATIO'],
      },
      {
        id: 'push',
        parent: 'push',
        limits: ['BROADCAST_MAX_PER_DAY'],
        children: ['messagePush', 'callPush', 'broadcastPush'],
      },
    ],
  },
];

export const CHAT_DEPENDENTS = new Set<AdminFeatureKey>([
  'privateEvents', 'friendChallenges', 'diligence', 'push', 'privateEventSharing',
  'friendCalls', 'friendVoiceCalls', 'friendVideoCalls',
  'messagePush', 'callPush', 'broadcastPush',
  'chatImages', 'chatVoice', 'friendSuggestions', 'friendSearch',
]);

export const CASCADE_HINT: Partial<Record<AdminFeatureKey, I18nKey>> = {
  chat: 'settingsChatCascadeHint',
  privateEvents: 'settingsPrivateEventsCascadeHint',
  tutor: 'settingsTutorCascadeHint',
  push: 'settingsPushCascadeHint',
  liveCall: 'settingsLiveCallCascadeHint',
  vision: 'settingsVisionCascadeHint',
  friendCalls: 'settingsFriendCallsCascadeHint',
};

/** Tìm thẻ chứa một khóa bất kỳ (dùng để hiện số thay đổi / lỗi trên từng thẻ lọc). */
export const KEY_TO_TAB: Record<string, FeatureTabId> = (() => {
  const map: Record<string, FeatureTabId> = {};
  for (const tab of FEATURE_TABS) {
    for (const group of tab.groups) {
      if (group.parent) map[group.parent] = tab.id;
      for (const child of group.children) map[child] = tab.id;
      for (const limit of group.limits) map[limit] = tab.id;
    }
  }
  return map;
})();

/** Chuẩn hóa tiếng Việt không dấu để ô tìm kiếm khớp cả có dấu lẫn không dấu. */
export function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .trim()
    .toLowerCase();
}

export type PauseState = {
  pausedByParent: boolean;
  friendCallsBothOff: boolean;
  reasonKey?: I18nKey;
};

/** Tính trạng thái tạm dừng theo quan hệ cha-con đúng như runtimeSettings.ts ở Gateway. */
export function computePauseState(
  key: AdminFeatureKey,
  data: AdminSettings,
  features: Record<AdminFeatureKey, boolean>,
): PauseState {
  const serverOn = data.ceilings[key] === true;
  if (!serverOn || !features[key]) {
    return { pausedByParent: false, friendCallsBothOff: false };
  }

  const isOn = (k: AdminFeatureKey) => data.ceilings[k] === true && features[k];
  const chatEff = isOn('chat');
  const privateEventsEff = chatEff && isOn('privateEvents');
  const liveCallEff = isOn('liveCall');
  const visionEff = isOn('vision');
  const tutorEff = isOn('tutor');
  const friendCallsBothOffSelf =
    data.ceilings.friendVoiceCalls !== undefined &&
    !isOn('friendVoiceCalls') &&
    !isOn('friendVideoCalls');
  const friendCallsPresent = data.ceilings.friendCalls !== undefined;
  const friendCallsEff = friendCallsPresent
    ? chatEff && isOn('friendCalls') && !friendCallsBothOffSelf
    : true;
  const pushOn = isOn('push');

  if (CHAT_DEPENDENTS.has(key) && !chatEff) {
    return { pausedByParent: true, friendCallsBothOff: false, reasonKey: 'settingsPausedByChat' };
  }
  if (key === 'privateEventSharing' && !privateEventsEff) {
    return { pausedByParent: true, friendCallsBothOff: false, reasonKey: 'settingsPausedByPrivateEvents' };
  }
  if (key === 'liveVideo' && !liveCallEff) {
    return { pausedByParent: true, friendCallsBothOff: false, reasonKey: 'settingsPausedByLiveCall' };
  }
  if ((key === 'friendVoiceCalls' || key === 'friendVideoCalls') && friendCallsPresent && !isOn('friendCalls')) {
    return { pausedByParent: true, friendCallsBothOff: false, reasonKey: 'settingsPausedByFriendCalls' };
  }
  if (key === 'friendCalls' && friendCallsBothOffSelf) {
    return { pausedByParent: false, friendCallsBothOff: true, reasonKey: 'settingsFriendCallsBothOff' };
  }
  if ((key === 'visionCamera' || key === 'visionChatImage') && !visionEff) {
    return { pausedByParent: true, friendCallsBothOff: false, reasonKey: 'settingsPausedByVision' };
  }
  if ((key === 'tutorCards' || key === 'tutorQuiz' || key === 'tutorQuickReplies') && !tutorEff) {
    return { pausedByParent: true, friendCallsBothOff: false, reasonKey: 'settingsPausedByTutor' };
  }
  if ((key === 'messagePush' || key === 'broadcastPush') && !pushOn) {
    return { pausedByParent: true, friendCallsBothOff: false, reasonKey: 'settingsPausedByPush' };
  }
  if (key === 'callPush') {
    const missingPush = !pushOn;
    const missingFriendCalls = friendCallsPresent && !friendCallsEff;
    if (missingPush && missingFriendCalls) {
      return { pausedByParent: true, friendCallsBothOff: false, reasonKey: 'settingsPausedByPushAndFriendCalls' };
    }
    if (missingPush) {
      return { pausedByParent: true, friendCallsBothOff: false, reasonKey: 'settingsPausedByPush' };
    }
    if (missingFriendCalls) {
      return { pausedByParent: true, friendCallsBothOff: false, reasonKey: 'settingsPausedByFriendCalls' };
    }
  }
  return { pausedByParent: false, friendCallsBothOff: false };
}
