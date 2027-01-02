/**
 * Bảng Bạn học hợp tác — chuyển từ `apps/mfe-learner/src/friends/FriendsPanel.tsx`.
 * Người trước, việc sau: danh sách bạn, gợi ý, rồi hoạt động chung và thẻ mời.
 * Không bịa dữ liệu: mọi trạng thái lấy trực tiếp từ Gateway qua `friendsApi`.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { FriendQuest, FriendsResponse } from '@vietlearning/contracts/api';
import { session } from '../auth/session';
import { friendsMessages } from '../i18n/social';
import { tourTarget } from '../shell/tourTargets';
import { QuietButton, WebField } from '../more/WebControls';
import { theme } from '../theme';
import { dayKey, friendsApi, type FriendsApi } from './friendsApi';
import { FriendsEmptyState } from './FriendParts';
import { FriendRow } from './FriendRow';
import { InviteCard, shareInvite } from './InviteCard';
import { FriendActivities } from './FriendActivities';
import { DiligencePanel } from './DiligencePanel';
import { ConnectedVerifiedXp } from './VerifiedXpPanel';
import {
  resolveFriendActivityFlags,
  type FriendActivityFlags,
} from './featureFlags';

/** Danh sách dài hơn mức này thì gập lại; dài hơn mức sau thì có ô lọc tên */
const FIRST = 5;
const FILTER_FROM = 9;

/** "Hòa" tìm được bằng "hoa" */
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');

type Msg = { kind: 'ok' | 'error'; text: string } | null;

export interface FriendsPanelProps {
  api?: FriendsApi;
  messagingEnabled?: boolean;
  flags?: FriendActivityFlags;
  /** Đổi số thì tải lại danh sách bạn */
  revision?: number;
  /** Từ khóa lọc do FriendsScreen giữ (không truyền thì tự quản khi đủ dài) */
  filter?: string;
  onFilterChange?: (next: string) => void;
  /** Vừa kết bạn bằng mã mời */
  onFriendAdded?: () => void;
  /** Số bạn sau mỗi lần tải (chưa đặt tên thì là 0) */
  onCount?: (friends: number) => void;
  /** Gợi ý kết bạn, nằm sau danh sách bạn như web */
  suggestions?: ReactNode;
  /** Nhắc việc còn thiếu để bạn học nhắn tin được; chỉ hiện khi đã có bạn */
  messagingNotice?: ReactNode;
  onOpenProfile?: () => void;
  onOpenFind?: () => void;
  onMessageFriend?: (friendshipId: string) => void;
}

export function FriendsPanel({
  api = friendsApi,
  messagingEnabled = false,
  flags,
  revision = 0,
  filter: filterProp,
  onFilterChange,
  onFriendAdded,
  onCount,
  suggestions,
  messagingNotice,
  onOpenProfile,
  onOpenFind,
  onMessageFriend,
}: FriendsPanelProps) {
  const resolvedFlags = resolveFriendActivityFlags(flags);
  const hasActivities =
    resolvedFlags.privateEventsEnabled || resolvedFlags.friendChallengesEnabled;
  const diligenceActive = resolvedFlags.diligenceEnabled && messagingEnabled;
  const t = friendsMessages.useT();
  const formatErr = useCallback((err: unknown): string => {
    const x = err as { kind?: string; code?: string; status?: number } | null;
    if (x?.kind === 'offline' || x?.kind === 'timeout') return t('offline');
    if (x?.status === 429) return t('err.rate');
    switch (x?.code) {
      case 'invite_invalid': return t('err.invite_invalid');
      case 'self_invite': return t('err.self_invite');
      case 'already_friends': return t('err.already_friends');
      default: return t('err.other');
    }
  }, [t]);
  const [data, setData] = useState<FriendsResponse | null>(null);
  const [load, setLoad] = useState<'loading' | 'ok' | 'error'>('loading');
  const [loadErr, setLoadErr] = useState('');
  const [loadOffline, setLoadOffline] = useState(false);
  const [all, setAll] = useState(false);
  const [localFilter, setLocalFilter] = useState('');
  const filter = filterProp ?? localFilter;
  const setFilter = onFilterChange ?? setLocalFilter;
  const [busy, setBusyState] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [msg, setMsg] = useState<Msg>(null);
  const alive = useRef(true);
  const reqIdRef = useRef(0);
  const count = useRef(onCount);
  count.current = onCount;

  const refresh = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    try {
      const next = await api.list(dayKey());
      if (!alive.current || reqId !== reqIdRef.current) return;
      setData(next);
      count.current?.(next.displayName ? next.friends.length : 0);
      setLoad('ok');
    } catch (e) {
      if (!alive.current || reqId !== reqIdRef.current) return;
      const text = formatErr(e);
      setLoadErr(text === t('err.other') ? t('failed') : text);
      setLoadOffline(text === t('offline'));
      setLoad('error');
    }
  }, [api, formatErr, t]);

  useEffect(() => {
    alive.current = true;
    void refresh();
    const unsubscribe = session.onUserChange(() => {
      if (!alive.current) return;
      setMsg(null);
      setFilter('');
      setAll(false);
      setData(null);
      setLoad('loading');
      void refresh();
    });
    return () => {
      alive.current = false;
      unsubscribe();
    };
  }, [refresh]);

  useEffect(() => {
    if (revision) void refresh();
  }, [refresh, revision]);

  const run = async (what: string, fn: () => Promise<Msg>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyState(what);
    setMsg(null);
    try {
      const nextMsg = await fn();
      if (alive.current) setMsg(nextMsg);
    } catch (e) {
      if (alive.current) setMsg({ kind: 'error', text: formatErr(e) });
    } finally {
      await refresh();
      busyRef.current = false;
      if (alive.current) setBusyState(null);
    }
  };

  if (load === 'loading') {
    return (
      <FriendsEmptyState mood="suy-nghi" size={80} title={t('loading')} />
    );
  }

  if (load === 'error' || !data) {
    return (
      <FriendsEmptyState
        mood={loadOffline ? 'ngu' : 'buon'}
        tone="error"
        size={80}
        title={loadErr}
        action={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('retry')}
            onPress={() => {
              setLoad('loading');
              void refresh();
            }}
            style={({ pressed }) => [
              styles.quietBlock,
              pressed && styles.pressedSoft,
            ]}
          >
            <Text style={styles.quietBtnText}>{t('retry')}</Text>
          </Pressable>
        }
      />
    );
  }

  if (!data.displayName) {
    return (
      <View style={styles.card}>
        <Pressable
          testID="friends-open-profile"
          accessibilityRole="button"
          accessibilityLabel={t('nameSetupLink')}
          onPress={onOpenFind ?? onOpenProfile}
          style={({ pressed }) => [
            styles.ctaBlock,
            pressed && styles.ctaPressed,
          ]}
        >
          <Text style={styles.ctaText}>{t('nameSetupLink')}</Text>
        </Pressable>
      </View>
    );
  }

  const friends: readonly FriendQuest[] = data.friends;
  const wanted = plain(filter.trim());
  const found = wanted ? friends.filter(friend => plain(friend.displayName).includes(wanted)) : friends;
  const shown = all || wanted ? found : found.slice(0, FIRST);

  const invite = (
    <View ref={tourTarget('friends-invite')} collapsable={false}>
    <InviteCard
      invite={data.invite}
      lead={friends.length === 0}
      busy={busy}
      onShare={() => void run('invite', async () => {
        // Mã đang có thì dùng lại: tạo mã mới là link đã gửi trước đó hỏng
        const ready = data.invite ?? await api.invite();
        await shareInvite(ready.code, t('shareText'));
        return null;
      })}
      onRenew={() => void run('renew', async () => (await api.invite(), null))}
      onAccept={async code => {
        let done = false;
        await run('accept', async () => {
          const added = await api.accept(code, dayKey());
          done = true;
          onFriendAdded?.();
          return { kind: 'ok', text: t('acceptOk', { name: added.displayName }) };
        });
        return done;
      }}
    />
    </View>
  );

  return (
    <View style={styles.stack}>
      {msg ? (
        <View
          accessibilityRole={msg.kind === 'error' ? 'alert' : undefined}
          accessibilityLiveRegion="polite"
          style={[styles.msgBox, msg.kind === 'error' && styles.msgErrorBox]}
        >
          <Text style={[styles.msgText, msg.kind === 'error' && styles.msgErrorText]}>{msg.text}</Text>
        </View>
      ) : null}

      {messagingEnabled && friends.length > 0 ? messagingNotice : null}

      {friends.length === 0 ? (
        <>
          <FriendsEmptyState mood="chao" size={112} title={t('empty')} />
          {invite}
        </>
      ) : (
        <View style={styles.section}>
          <View style={styles.sectionTitleRow}>
            <Text testID="friends-title" accessibilityRole="header" style={styles.title}>{t('friendsSection')}</Text>
            <View style={styles.countBadge} accessible={false}>
              <Text style={styles.countText}>{friends.length}</Text>
            </View>
          </View>
          {filterProp === undefined && friends.length >= FILTER_FROM ? (
            <WebField testID="friends-filter" accessibilityLabel={t('filter')} placeholder={t('filter')} autoCorrect={false} value={filter} onChangeText={setFilter} />
          ) : null}
          <View>
            {shown.map((friend, index) => (
              <View key={friend.id} style={index > 0 ? styles.rowDivider : undefined}>
                <FriendRow
                  friend={friend}
                  busy={busy !== null}
                  messagingEnabled={messagingEnabled}
                  pending={busy === `goal:${friend.id}` ? 'goal' : busy === `remove:${friend.id}` ? 'remove' : null}
                  onGoal={g => void run(`goal:${friend.id}`, async () => (await api.setGoal(friend.id, g, dayKey()), null))}
                  onRemove={() => void run(`remove:${friend.id}`, async () => (await api.remove(friend.id), null))}
                  onMessage={onMessageFriend}
                />
              </View>
            ))}
          </View>
          {found.length === 0 ? (
            <View style={styles.emptyFilter}>
              <Text accessibilityLiveRegion="polite" style={styles.note}>{t('filterNone')}</Text>
              {onOpenFind ? (
                <QuietButton fullWidth label={t('filterFindAll')} onPress={onOpenFind} />
              ) : null}
            </View>
          ) : null}
          {found.length > shown.length ? (
            <QuietButton fullWidth label={t('all', { n: found.length })} onPress={() => setAll(true)} />
          ) : null}
        </View>
      )}

      {suggestions}

      {messagingEnabled && hasActivities ? (
        <FriendActivities
          friends={data.friends}
          messagingEnabled={messagingEnabled}
          flags={resolvedFlags}
        />
      ) : null}

      {diligenceActive || data.verifiedXpShared ? (
        <ConnectedVerifiedXp name={data.displayName} friends={data.friends} enabled={diligenceActive} />
      ) : null}

      {diligenceActive || data.diligenceShared ? (
        <DiligencePanel friends={data.friends} enabled={diligenceActive} />
      ) : null}

      {friends.length > 0 ? invite : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 10,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 13,
    gap: 10,
  },
  section: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
    paddingTop: 12,
    gap: 8,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  countBadge: {
    minWidth: 23,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12,
    color: theme.colors.accent,
    includeFontPadding: false,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
  },
  emptyFilter: {
    gap: 8,
    paddingVertical: 4,
  },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 19,
    lineHeight: 23,
    color: theme.colors.heading,
  },
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 20.15,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  msgBox: {
    backgroundColor: theme.colors.surface2,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  msgErrorBox: {
    backgroundColor: theme.colors.dangerSoft,
  },
  msgText: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 21,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  msgErrorText: {
    fontFamily: theme.fonts.bodyExtraBold,
    color: theme.colors.dangerInk,
  },
  ctaBlock: {
    width: '100%',
    minHeight: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    paddingHorizontal: 18,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 3,
  },
  ctaPressed: {
    transform: [{ translateY: 2 }],
    boxShadow: `0 1px 0 ${theme.colors.btnEdge}`,
  },
  ctaText: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 19.55,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  quietBlock: {
    width: '100%',
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 11,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quietBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 15.4,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  pressedSoft: {
    backgroundColor: theme.colors.surface2,
  },
});
