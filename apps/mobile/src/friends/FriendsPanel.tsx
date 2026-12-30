/**
 * Bảng Bạn học hợp tác — chuyển từ `apps/mfe-learner/src/friends/FriendsPanel.tsx`.
 * Không bịa dữ liệu: mọi trạng thái lấy trực tiếp từ Gateway qua `friendsApi`.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { FriendQuest, FriendsResponse } from '@vietlearning/contracts/api';
import { session } from '../auth/session';
import { friendsMessages } from '../i18n/social';
import { useUiLanguage } from '../i18n';
import { tourTarget } from '../shell/tourTargets';
import { theme } from '../theme';
import { dayKey, friendsApi, type FriendsApi } from './friendsApi';
import {
  BusyLabel,
  FriendsEmptyState,
  LetterNoteIcon,
} from './FriendParts';
import { QuestCard } from './QuestCard';
import { FriendAvatar } from './FriendAvatar';
import { FriendActivities } from './FriendActivities';
import { DiligencePanel } from './DiligencePanel';
import { ConnectedVerifiedXp } from './VerifiedXpPanel';
import {
  resolveFriendActivityFlags,
  type FriendActivityFlags,
} from './featureFlags';

/** Mở thẳng màn nhập mã đã điền sẵn trên web (cùng link với nút Gửi link mời của web) */
const INVITE_LINK = 'https://app.becutit.me/moi/';

type Msg = { kind: 'ok' | 'error'; text: string } | null;

export interface FriendsPanelProps {
  api?: FriendsApi;
  messagingEnabled?: boolean;
  flags?: FriendActivityFlags;
  /** Đổi số thì tải lại danh sách bạn */
  revision?: number;
  /** Vừa kết bạn bằng mã mời */
  onFriendAdded?: () => void;
  /** Gợi ý kết bạn, nằm sau danh sách bạn như web */
  suggestions?: ReactNode;
  /** Nhắc việc còn thiếu để bạn học nhắn tin được; chỉ hiện khi đã có bạn */
  messagingNotice?: ReactNode;
  onOpenProfile?: () => void;
  onMessageFriend?: (friendshipId: string) => void;
}

export function FriendsPanel({
  api = friendsApi,
  messagingEnabled = false,
  flags,
  revision = 0,
  onFriendAdded,
  suggestions,
  messagingNotice,
  onOpenProfile,
  onMessageFriend,
}: FriendsPanelProps) {
  const resolvedFlags = resolveFriendActivityFlags(flags);
  const hasActivities =
    resolvedFlags.privateEventsEnabled || resolvedFlags.friendChallengesEnabled;
  const diligenceActive = resolvedFlags.diligenceEnabled && messagingEnabled;
  const t = friendsMessages.useT();
  const lang = useUiLanguage();
  const formatErr = useCallback((err: unknown): string => {
    const x = err as { kind?: string; code?: string; status?: number } | null;
    if (x?.kind === 'offline' || x?.kind === 'timeout') return t('offline');
    if (x?.status === 429) return t('err.rate');
    switch (x?.code) {
      case 'invite_invalid': return t('err.invite_invalid');
      case 'self_invite': return t('err.self_invite');
      case 'already_friends': return t('err.already_friends');
      case 'friend_limit': return t('err.friend_limit');
      case 'display_name_required': return t('err.display_name_required');
      default: return t('err.other');
    }
  }, [t]);
  const [data, setData] = useState<FriendsResponse | null>(null);
  const [load, setLoad] = useState<'loading' | 'ok' | 'error'>('loading');
  const [loadErr, setLoadErr] = useState('');
  const [loadOffline, setLoadOffline] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusyState] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [msg, setMsg] = useState<Msg>(null);
  const alive = useRef(true);
  const reqIdRef = useRef(0);

  const refresh = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    try {
      const next = await api.list(dayKey());
      if (!alive.current || reqId !== reqIdRef.current) return;
      setData(next);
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
      setCode('');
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
        <Text style={styles.note}>{t('nameSetup')}</Text>
        <Pressable
          testID="friends-open-profile"
          accessibilityRole="button"
          accessibilityLabel={t('nameSetupLink')}
          onPress={onOpenProfile}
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

  const displayName = data.displayName;
  const friends: readonly FriendQuest[] = data.friends;
  const full = friends.length >= data.maxFriends;
  const acceptDisabled = busy !== null || code.trim().length < 8;

  const handleShareCode = async (inviteCode: string) => {
    try {
      await Share.share({ message: `${t('shareText')}\n${INVITE_LINK}${encodeURIComponent(inviteCode)}` });
    } catch {
      // Người dùng huỷ hoặc thiết bị không chia sẻ được.
    }
  };

  const handleAccept = () => {
    if (acceptDisabled) return;
    void run('accept', async () => {
      const added = await api.accept(code.trim(), dayKey());
      setCode('');
      onFriendAdded?.();
      return { kind: 'ok', text: t('acceptOk', { name: added.displayName }) };
    });
  };

  return (
    <View style={styles.stack}>
      {/* Bảng tên của tôi (.card.friend-event.notice-board) */}
      <View
        style={styles.noticeBoard}
        accessibilityLabel={t('profileEyebrow')}
      >
        <View style={styles.paperPin} pointerEvents="none" />
        <FriendAvatar kind="own" name={displayName} />
        <View style={styles.noticeCopy}>
          <Text style={styles.eyebrow}>
            {t('profileEyebrow').toUpperCase()}
          </Text>
          <Text style={styles.noticeTitle}>
            {t('youAre', { name: displayName })}
          </Text>
        </View>
      </View>

      {messagingEnabled && friends.length > 0 ? messagingNotice : null}

      {messagingEnabled && hasActivities ? (
        <FriendActivities
          friends={data.friends}
          messagingEnabled={messagingEnabled}
          flags={resolvedFlags}
        />
      ) : null}

      {friends.length === 0 ? (
        <FriendsEmptyState
          mood="chao"
          size={112}
          title={t('empty')}
        />
      ) : (
        friends.map(friend => (
          <QuestCard
            key={friend.id}
            friend={friend}
            busy={busy !== null}
            messagingEnabled={messagingEnabled}
            pending={
              busy === `goal:${friend.id}`
                ? 'goal'
                : busy === `remove:${friend.id}`
                  ? 'remove'
                  : null
            }
            onGoal={g =>
              void run(`goal:${friend.id}`, async () => {
                await api.setGoal(friend.id, g, dayKey());
                return null;
              })
            }
            onRemove={() =>
              void run(`remove:${friend.id}`, async () => {
                await api.remove(friend.id);
                return null;
              })
            }
            onMessage={onMessageFriend}
          />
        ))
      )}

      {suggestions}

      {diligenceActive || data.verifiedXpShared ? (
        <ConnectedVerifiedXp
          name={data.displayName ?? ''}
          friends={data.friends}
          enabled={diligenceActive}
        />
      ) : null}

      {diligenceActive || data.diligenceShared ? (
        <DiligencePanel
          friends={data.friends}
          enabled={diligenceActive}
        />
      ) : null}

      {msg ? (
        <View
          accessibilityRole={msg.kind === 'error' ? 'alert' : undefined}
          accessibilityLiveRegion="polite"
          style={[styles.msgBox, msg.kind === 'error' && styles.msgErrorBox]}
        >
          <Text
            style={[styles.msgText, msg.kind === 'error' && styles.msgErrorText]}
          >
            {msg.text}
          </Text>
        </View>
      ) : null}

      {full ? (
        <View style={styles.card}>
          <Text style={styles.note}>{t('full', { n: data.maxFriends })}</Text>
        </View>
      ) : (
        <>
          {/* Thẻ mời bạn (.card.invite-card) */}
          <View style={styles.card}>
            <View style={styles.insetHead}>
              <View style={styles.insetCopy}>
                <Text style={styles.eyebrow}>
                  {t('inviteEyebrow').toUpperCase()}
                </Text>
                <Text style={styles.inviteTitle}>
                  {t('inviteTitle')}
                </Text>
              </View>
              <View style={styles.miniDetail} pointerEvents="none">
                <LetterNoteIcon width={48} height={42} />
              </View>
            </View>

            {data.invite ? (
              <View style={styles.stack}>
                <Text style={styles.lbl}>{t('inviteCode')}</Text>
                <View style={styles.inviteCodeBox}>
                  <Text
                    testID="friend-invite-code"
                    selectable
                    style={styles.inviteCodeText}
                  >
                    {data.invite.code}
                  </Text>
                </View>
                <Text style={styles.note}>
                  {t('inviteExpires', {
                    when: new Date(data.invite.expiresAt).toLocaleString(
                      lang === 'en' ? 'en-GB' : 'vi-VN',
                      { dateStyle: 'short', timeStyle: 'short' },
                    ),
                  })}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('share')}
                  onPress={() => void handleShareCode(data.invite!.code)}
                  style={({ pressed }) => [
                    styles.ctaBlock,
                    pressed && styles.ctaPressed,
                  ]}
                >
                  <Text style={styles.ctaText}>{t('share')}</Text>
                </Pressable>
              </View>
            ) : null}

            <Pressable
              ref={tourTarget('friends-invite')}
              accessibilityRole="button"
              disabled={busy !== null}
              accessibilityState={{ disabled: busy !== null }}
              onPress={() =>
                void run('invite', async () => {
                  await api.invite();
                  return null;
                })
              }
              style={({ pressed }) => [
                data.invite ? styles.quietBlock : styles.ctaBlock,
                busy !== null && !data.invite && styles.ctaDisabled,
                pressed &&
                  busy === null &&
                  (data.invite ? styles.pressedSoft : styles.ctaPressed),
              ]}
            >
              <BusyLabel
                busy={busy === 'invite'}
                label={
                  data.invite
                    ? t('inviteNew')
                    : t('inviteCreate')
                }
                busyLabel={t('working')}
                color={
                  data.invite
                    ? theme.colors.ink
                    : busy !== null
                      ? theme.colors.inkMuted
                      : theme.colors.accentInk
                }
                textStyle={
                  data.invite
                    ? styles.quietBtnText
                    : [styles.ctaText, busy !== null && styles.ctaTextDisabled]
                }
              />
            </Pressable>
          </View>

          {/* Form nhập mã mời */}
          <View style={styles.card}>
            <Text style={styles.lbl}>{t('acceptLabel')}</Text>
            <TextInput
              testID="friend-code-input"
              accessibilityLabel={t('acceptLabel')}
              style={styles.codeInput}
              value={code}
              maxLength={20}
              autoComplete="off"
              autoCorrect={false}
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="XXXX-XXXX"
              placeholderTextColor={theme.colors.inkMuted}
              returnKeyType="done"
              onSubmitEditing={handleAccept}
              onChangeText={setCode}
            />
            <Pressable
              testID="friend-accept-btn"
              accessibilityRole="button"
              disabled={acceptDisabled}
              accessibilityState={{ disabled: acceptDisabled }}
              onPress={handleAccept}
              style={({ pressed }) => [
                styles.ctaBlock,
                acceptDisabled && styles.ctaDisabled,
                pressed && !acceptDisabled && styles.ctaPressed,
              ]}
            >
              <BusyLabel
                busy={busy === 'accept'}
                label={t('acceptBtn')}
                busyLabel={t('working')}
                color={
                  acceptDisabled
                    ? theme.colors.inkMuted
                    : theme.colors.accentInk
                }
                textStyle={[
                  styles.ctaText,
                  acceptDisabled && styles.ctaTextDisabled,
                ]}
              />
            </Pressable>
          </View>
        </>
      )}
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
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 20.15,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  lbl: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  eyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1.3,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  // Bảng tên (.notice-board)
  noticeBoard: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    backgroundColor: theme.colors.zoneFriends,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 13,
    marginBottom: 3,
    boxShadow: `0 2px 0 ${theme.colors.line}`,
  },
  paperPin: {
    position: 'absolute',
    top: 8,
    right: 12,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#8fb2bd',
    borderWidth: 2,
    borderColor: '#527682',
    boxShadow: `0 2px 0 ${theme.colors.bookRim}`,
  },
  noticeCopy: {
    flex: 1,
    minWidth: 0,
  },
  noticeTitle: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 20,
    lineHeight: 25,
    letterSpacing: -0.4,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  // Thẻ mời (.inset-head)
  insetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 7,
    backgroundColor: theme.colors.surface2,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  insetCopy: {
    flex: 1,
    minWidth: 0,
  },
  inviteTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 24,
    letterSpacing: -0.4,
    color: theme.colors.ink,
    marginTop: 4,
    marginBottom: 2,
    includeFontPadding: false,
  },
  miniDetail: {
    width: 48,
    height: 42,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inviteCodeBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.bookRim,
    borderRadius: 10,
    backgroundColor: theme.colors.zoneFriends,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  inviteCodeText: {
    fontFamily: Platform.select({
      ios: 'Menlo',
      android: 'monospace',
      default: 'monospace',
    }),
    fontWeight: '800',
    fontSize: 24,
    lineHeight: 29,
    letterSpacing: 3.36,
    color: theme.colors.ink,
  },
  codeInput: {
    width: '100%',
    minHeight: 48,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontFamily: Platform.select({
      ios: 'Menlo',
      android: 'monospace',
      default: 'monospace',
    }),
    fontSize: 15,
    color: theme.colors.ink,
  },
  // Thông báo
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
  // Nút chính / phụ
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
  ctaDisabled: {
    backgroundColor: theme.colors.line,
    borderColor: theme.colors.line,
    boxShadow: 'none',
  },
  ctaText: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 19.55,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  ctaTextDisabled: {
    color: theme.colors.inkMuted,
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
