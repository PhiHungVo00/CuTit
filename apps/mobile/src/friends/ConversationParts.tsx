/**
 * Các mảnh giao diện cuộc trò chuyện khớp `apps/mfe-social/src/chat/MessageBubble.tsx`,
 * `apps/mfe-social/src/groups/extras.tsx`, `ReadBy.tsx` và `systemText.ts`.
 */
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { SystemEvent, WsServerFrame } from '@vietlearning/contracts/api/chat-social';
import { socialFullMessages, socialGroupMessages } from '../i18n/social';
import { theme } from '../theme';
import { social } from './SocialRoutes';

const ICON_PATHS = {
  phone: 'M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.6 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.6 3.6a1 1 0 0 1-.25 1z',
  video: 'M4 6h10a2 2 0 0 1 2 2v2.5l5-3v9l-5-3V16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z',
  info: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z',
  image: 'M21 19V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z',
  clip: 'M16.5 6v11.5a4 4 0 0 1-8 0V5a2.5 2.5 0 0 1 5 0v10.5a1 1 0 0 1-2 0V6H10v9.5a2.5 2.5 0 0 0 5 0V5a4 4 0 0 0-8 0v12.5a5.5 5.5 0 0 0 11 0V6h-1.5z',
  mic: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-2.1A7 7 0 0 0 19 12z',
  send: 'M2.01 21L23 12 2.01 3 2 10l15 2-15 2z',
} as const;

const STROKE_ICON_PATHS = {
  message: 'M4 5h16v11H9l-5 4z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M21 21l-4.35-4.35',
  flag: 'M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z M4 22v-7',
  profile: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  ban: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M4.93 4.93l14.14 14.14',
  close: 'M18 6L6 18 M6 6l12 12',
  link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71 M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  hash: 'M4 9h16 M4 15h16 M10 3L8 21 M16 3l-2 18',
  chevronRight: 'M9 18l6-6-6-6',
} as const;

export type ChatActionIconName = keyof typeof ICON_PATHS | keyof typeof STROKE_ICON_PATHS;

export function ChatActionIcon({
  name,
  size = 20,
  color = theme.colors.ink,
}: {
  name: ChatActionIconName;
  size?: number;
  color?: string;
}) {
  if (name in STROKE_ICON_PATHS) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
        <Path
          d={STROKE_ICON_PATHS[name as keyof typeof STROKE_ICON_PATHS]}
          fill="none"
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      <Path d={ICON_PATHS[name as keyof typeof ICON_PATHS]} fill={color} />
    </Svg>
  );
}

export const formatChatTime = (iso: string, lang: 'vi' | 'en') =>
  new Date(iso).toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });

export type QueuedMediaPayload = {
  uri: string;
  name: string;
  type: string;
  width?: number;
  height?: number;
  durationMs?: number;
  size: number;
  waveform?: number[];
};

export type QueuedChatMessage = {
  clientMsgId: string;
  kind: 'text' | 'image' | 'voice';
  body?: string;
  media?: QueuedMediaPayload;
  status: 'pending' | 'failed';
  error?: string;
  unsaved?: boolean;
  requiresConfirmation?: boolean;
  createdAt: string;
};

type GT = ReturnType<typeof socialGroupMessages.useT>;

/** Dựng chữ tin hệ thống nhóm giống `apps/mfe-social/src/groups/systemText.ts`. */
export function systemText(ev: SystemEvent, names: ReadonlyMap<string, string>, tg: GT): string {
  const who = (id: string) => names.get(id) ?? tg('group.sys.someone');
  switch (ev.type) {
    case 'group_created':
      return tg('group.sys.created', { by: who(ev.byUserId) });
    case 'member_added':
      return tg('group.sys.added', { by: who(ev.byUserId), who: who(ev.userId) });
    case 'member_removed':
      return tg('group.sys.removed', { by: who(ev.byUserId), who: who(ev.userId) });
    case 'member_left':
      return tg('group.sys.left', { who: who(ev.userId) });
    case 'title_changed':
      return tg('group.sys.title', { by: who(ev.byUserId), title: ev.title });
    default:
      return '';
  }
}

export function SystemLine({ ev, names }: { ev: SystemEvent; names: ReadonlyMap<string, string> }) {
  const tg = socialGroupMessages.useT();
  const text = systemText(ev, names, tg);
  if (!text) return null;
  return <Text style={styles.systemLine}>{text}</Text>;
}

/** Khớp `PendingBubble` trong `apps/mfe-social/src/chat/MessageBubble.tsx`. */
export function PendingMessageBubble({
  item,
  onResend,
  onDiscard,
}: {
  item: QueuedChatMessage;
  onResend: (clientMsgId: string) => void;
  onDiscard: (clientMsgId: string) => void;
}) {
  const t = socialFullMessages.useT();
  const why =
    item.requiresConfirmation ? t('chat.recoveredReview')
      : item.error === 'outbox_storage_failed' ? t('chat.outboxStorage')
      : item.error === 'outbox_media_unavailable' ? t('chat.recoveryMediaMissing')
      : item.error === 'chat_rate'
      ? t('chat.rate')
      : item.error === 'not_a_member'
        ? t('chat.notMember')
        : item.error === 'blocked' || item.error === 'peer_unavailable'
          ? t('chat.blockedSend')
          : item.error === 'storage_full'
            ? t('media.storageFull')
            : item.error === 'attachment_invalid' || item.error === 'file_too_large'
              ? t('media.badFile')
              : item.error === 'outbox_full'
                ? t('chat.outboxFull')
                : t('chat.cannotSend');

  const label =
    item.kind === 'image'
      ? t('list.image')
      : item.kind === 'voice'
        ? t('list.voice')
        : (item.body ?? '');

  return (
    <View testID={`chat-pending-${item.clientMsgId}`} style={styles.pendingWrap}>
      <View style={styles.ownBubble}>
        <Text style={styles.bubbleText}>{label}</Text>
      </View>
      {item.unsaved ? <Text style={styles.pendingStatus}>{t('chat.volatileMedia')}</Text> : null}
      {item.status === 'pending' ? (
        <Text accessibilityLiveRegion="polite" style={styles.pendingStatus}>
          {item.error === 'chat_rate' ? why : t('chat.sending')}
        </Text>
      ) : (
        <View accessibilityRole="alert" style={styles.failedRow}>
          <Text style={styles.failedText}>
            {t('chat.failed')}. {why}
          </Text>
          <View style={styles.failedActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('chat.resend')}
              onPress={() => onResend(item.clientMsgId)}
              style={styles.chipBtn}
            >
              <Text style={styles.chipText}>{t('chat.resend')}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('chat.discard')}
              onPress={() => onDiscard(item.clientMsgId)}
              style={styles.chipBtn}
            >
              <Text style={[styles.chipText, styles.chipMuted]}>{t('chat.discard')}</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

const TYPING_MS = 4000;

/** "X đang gõ…" cho nhóm ≤ 50 người — khớp `Typing` trong `apps/mfe-social/src/groups/extras.tsx`. */
export function TypingStrip({
  typingUntil,
  names,
}: {
  typingUntil: Record<string, number>;
  names: ReadonlyMap<string, string>;
}) {
  const tg = socialGroupMessages.useT();
  const [, tick] = useState(0);
  const now = Date.now();
  const activeIds = Object.keys(typingUntil).filter(id => (typingUntil[id] ?? 0) > now);

  useEffect(() => {
    if (activeIds.length === 0) return;
    const timer = setTimeout(() => tick(n => n + 1), TYPING_MS + 50);
    return () => clearTimeout(timer);
  }, [typingUntil, activeIds.length]);

  const who = activeIds.map(id => names.get(id)).filter((name): name is string => Boolean(name));
  if (who.length === 0) return null;

  return (
    <Text testID="chat-typing" accessibilityLiveRegion="polite" style={styles.typing}>
      {tg('group.typing', { name: who.join(', ') })}
    </Text>
  );
}

export function nextTypingState(
  current: Record<string, number>,
  frame: WsServerFrame,
  cid: string,
): Record<string, number> | null {
  if (frame.t === 'typing' && frame.cid === cid) {
    return { ...current, [frame.userId]: Date.now() + TYPING_MS };
  }
  return null;
}

type Readers = { count: number; readers: { id: string; displayName: string }[] };

/** "Ai đã xem?" / "Đã xem bởi N" tải lười — khớp `apps/mfe-social/src/groups/ReadBy.tsx`. */
export function ReadByButton({ cid, seq }: { cid: string; seq: number }) {
  const t = socialFullMessages.useT();
  const tg = socialGroupMessages.useT();
  const [state, setState] = useState<'idle' | 'loading' | 'error' | Readers>('idle');

  useEffect(() => {
    setState('idle');
  }, [cid, seq]);

  const load = () => {
    setState('loading');
    void social.listGroupReaders(cid, seq, undefined).then(
      res => setState({ count: res.count, readers: res.readers }),
      () => setState('error'),
    );
  };

  if (typeof state === 'object') {
    return (
      <View testID="chat-read-by-result" style={styles.readByResult}>
        <Text accessibilityLiveRegion="polite" style={styles.readByText}>
          {tg('group.readByN', { n: state.count })}
        </Text>
        {state.readers.length > 0 ? (
          <Text style={styles.readByNames}>
            {state.readers.map(reader => reader.displayName).join(', ')}
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <Pressable
      testID="chat-read-by"
      accessibilityRole="button"
      disabled={state === 'loading'}
      onPress={load}
      style={styles.readByBtn}
    >
      <Text style={styles.chipText}>
        {state === 'loading' ? t('loading') : state === 'error' ? t('retry') : tg('group.readBy')}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  systemLine: {
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 4,
    textAlign: 'center',
    fontFamily: theme.fonts.body,
    fontSize: 13,
    color: theme.colors.inkMuted,
  },
  pendingWrap: {
    alignSelf: 'flex-end',
    alignItems: 'flex-end',
    maxWidth: '82%',
    gap: 4,
  },
  ownBubble: {
    backgroundColor: theme.colors.zoneTrail,
    borderRadius: 16,
    borderBottomRightRadius: 5,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  bubbleText: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.ink,
  },
  pendingStatus: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    color: theme.colors.inkMuted,
    paddingHorizontal: 4,
  },
  failedRow: {
    alignItems: 'flex-end',
    gap: 4,
    paddingHorizontal: 4,
  },
  failedText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 13,
    color: theme.colors.ink,
    textAlign: 'right',
  },
  failedActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 6,
  },
  chipBtn: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  chipText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 13,
    color: theme.colors.accentText,
  },
  chipMuted: {
    color: theme.colors.inkSoft,
  },
  typing: {
    paddingHorizontal: 14,
    paddingBottom: 4,
    fontFamily: theme.fonts.body,
    fontSize: 13,
    color: theme.colors.inkMuted,
  },
  readByBtn: {
    alignSelf: 'flex-end',
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  readByResult: {
    alignSelf: 'flex-end',
    alignItems: 'flex-end',
    gap: 2,
    paddingHorizontal: 4,
  },
  readByText: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    color: theme.colors.inkMuted,
  },
  readByNames: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    color: theme.colors.inkSoft,
    textAlign: 'right',
  },
});
