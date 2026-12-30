/**
 * Màn Thi đua (`/thi-dua`) — khớp `apps/mfe-learner/src/friends/CompeteScreen.tsx`.
 * Ghép lại 4 khối sẵn có (ChallengePanel, PrivateEventsPanel, ConnectedVerifiedXp, DiligencePanel).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { FriendsResponse } from '@vietlearning/contracts/api';
import { session } from '../auth/session';
import { defineMessages } from '../i18n';
import type { SubRouteProps } from '../more';
import { MoreBackButton, MoreZoneHeader } from '../more/MoreParts';
import { theme } from '../theme';
import { ChallengePanel } from './ChallengePanel';
import { DiligencePanel } from './DiligencePanel';
import { isEventSharingEnabled, resolveFriendActivityFlags, type FriendActivityFlags } from './featureFlags';
import { FriendsEmptyState } from './FriendParts';
import { dayKey, friendsApi, loadFriendActivityFlags, type FriendsApi } from './friendsApi';
import { PrivateEventsPanel } from './PrivateEventsPanel';
import { useSocialChatAvailable } from './SocialRoutes';
import { ConnectedVerifiedXp } from './VerifiedXpPanel';

const competeMessages = defineMessages(
  {
    eyebrow: 'Trò chơi và xếp hạng',
    title: 'Thi đua',
    backFriends: 'Bạn bè',
    loading: 'Đang tải…',
    offline: 'Phần thi đua cần mạng. Hãy thử lại khi có mạng.',
    failed: 'Chưa tải được, hãy thử lại.',
    retry: 'Thử lại',
    nameSetup: 'Đặt tên hiển thị trong Hồ sơ để tham gia thử thách và xếp hạng cùng bạn.',
    nameSetupLink: 'Mở Hồ sơ để đặt tên',
    emptyTitle: 'Chưa có bạn để thi đua',
    emptyBody: 'Kết bạn trước để cùng thử thách từ vựng, giữ chuỗi ngày và so XP đã xác minh.',
    findFriends: 'Tìm và kết bạn',
    allOffTitle: 'Thi đua tạm đóng',
    allOffBody: 'Các hoạt động thi đua hiện chưa mở cho phiên bản này. Bạn vẫn có thể học cùng bạn ở màn Bạn bè.',
    challengeTitle: 'Thử thách từ vựng',
    howChallenge: 'Mời một bạn cùng trả lời 5 câu từ vựng giống nhau trong 24 giờ, chỉ hai bạn thấy điểm sau khi cả hai nộp.',
    eventsTitle: 'Sự kiện nhóm',
    howEvents: 'Tham gia sự kiện mở trong nhóm chat của bạn, làm 5 câu 1 lượt và xem bảng điểm khi sự kiện kết thúc.',
    openMessages: 'Mở Tin nhắn nhóm',
    xpTitle: 'Chăm chỉ',
    howXp: 'Cùng bật chia sẻ để so XP tuần và chuỗi đã xác minh từ bài học trực tuyến với bạn bè.',
    openLesson: 'Học để tích XP',
    streakTitle: 'Chuỗi cùng bạn',
    howStreak: 'Mời bạn cùng hoàn tất ít nhất một bài thường trực tuyến mỗi ngày để nối chuỗi chung.',
  },
  {
    eyebrow: 'Games and rankings',
    title: 'Compete',
    backFriends: 'Friends',
    loading: 'Loading…',
    offline: 'Compete needs the internet. Please try again when you are online.',
    failed: 'Couldn’t load, please try again.',
    retry: 'Try again',
    nameSetup: 'Set your display name in Profile to join challenges and rankings with friends.',
    nameSetupLink: 'Open Profile to set a name',
    emptyTitle: 'No friends to compete with yet',
    emptyBody: 'Add a friend first to play vocabulary challenges, keep a shared streak and compare verified XP.',
    findFriends: 'Find and add friends',
    allOffTitle: 'Compete is not available yet',
    allOffBody: 'Competitive activities are currently turned off in this build. You can still study together in Friends.',
    challengeTitle: 'Vocabulary challenge',
    howChallenge: 'Invite a friend to answer the same 5 vocabulary questions within 24 hours; only you two see the scores after both submit.',
    eventsTitle: 'Group events',
    howEvents: 'Join open events from your chat groups, play one 5-question round and view standings after the event ends.',
    openMessages: 'Open group messages',
    xpTitle: 'Study habits',
    howXp: 'Opt in together to compare weekly verified XP and streaks from online lessons with friends.',
    openLesson: 'Study to earn XP',
    streakTitle: 'Friend Streak',
    howStreak: 'Invite a friend to each finish one regular online lesson on the same day to grow a shared streak.',
  },
);

export function CompeteScreen({
  open,
  api = friendsApi,
  messagingEnabled,
  flags,
}: SubRouteProps & {
  api?: FriendsApi;
  messagingEnabled?: boolean;
  flags?: FriendActivityFlags;
}) {
  const t = competeMessages.useT();
  const available = useSocialChatAvailable(messagingEnabled === undefined);
  const canMessage = messagingEnabled ?? available === true;
  const [gatewayFlags, setGatewayFlags] = useState<FriendActivityFlags>();

  useEffect(() => {
    if (flags || api !== friendsApi || !canMessage) {
      setGatewayFlags(undefined);
      return;
    }
    let controller: AbortController | undefined;
    const loadFlags = () => {
      controller?.abort();
      const op = new AbortController();
      controller = op;
      void loadFriendActivityFlags(op.signal)
        .then(result => {
          if (!op.signal.aborted) setGatewayFlags(result);
        })
        .catch(() => undefined);
    };
    loadFlags();
    const appSub = AppState.addEventListener('change', state => {
      if (state === 'active') loadFlags();
    });
    return () => {
      controller?.abort();
      appSub.remove();
    };
  }, [api, canMessage, flags]);

  const resolved = resolveFriendActivityFlags(flags ?? gatewayFlags);
  const challengeOn = canMessage && resolved.friendChallengesEnabled;
  const eventsOn = canMessage && resolved.privateEventsEnabled;
  const diligenceOn = canMessage && resolved.diligenceEnabled;

  const [data, setData] = useState<FriendsResponse | null>(null);
  const [load, setLoad] = useState<'loading' | 'ok' | 'error'>('loading');
  const [loadOffline, setLoadOffline] = useState(false);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const next = await api.list(dayKey());
      if (!alive.current) return;
      setData(next);
      setLoad('ok');
    } catch (e) {
      if (!alive.current) return;
      const x = e as { kind?: string } | null;
      setLoadOffline(x?.kind === 'offline' || x?.kind === 'timeout');
      setLoad('error');
    }
  }, [api]);

  useEffect(() => {
    alive.current = true;
    void refresh();
    const off = session.onUserChange(() => {
      if (!alive.current) return;
      setData(null);
      setLoad('loading');
      void refresh();
    });
    return () => {
      alive.current = false;
      off();
    };
  }, [refresh]);

  const anyFlagOn = challengeOn || eventsOn || diligenceOn;
  const showVerifiedXp = diligenceOn || data?.verifiedXpShared === true;
  const showDiligence = diligenceOn || data?.diligenceShared === true;
  const anyEnabled = anyFlagOn || showVerifiedXp || showDiligence;

  return (
    <ScrollView
      testID="compete-scroll"
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <MoreZoneHeader
        zone="friends"
        eyebrow={t('eyebrow')}
        title={t('title')}
        marginBottom={12}
      />

      <View style={styles.backWrap}>
        <MoreBackButton
          testID="compete-back"
          label={t('backFriends')}
          withArrowIcon
          onPress={() => open('/ban-be')}
        />
      </View>

      {load === 'loading' ? (
        <FriendsEmptyState mood="suy-nghi" size={80} title={t('loading')} />
      ) : load === 'error' || !data ? (
        <FriendsEmptyState
          mood={loadOffline ? 'ngu' : 'buon'}
          tone="error"
          size={80}
          title={t(loadOffline ? 'offline' : 'failed')}
          action={
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setLoad('loading');
                void refresh();
              }}
              style={({ pressed }) => [styles.quietBtn, pressed && styles.pressedSoft]}
            >
              <Text style={styles.quietBtnText}>{t('retry')}</Text>
            </Pressable>
          }
        />
      ) : !data.displayName ? (
        <View style={styles.card}>
          <Text style={styles.note}>{t('nameSetup')}</Text>
          <Pressable
            testID="compete-open-profile"
            accessibilityRole="button"
            onPress={() => open('/ho-so/ten-hien-thi')}
            style={({ pressed }) => [styles.cta, pressed && styles.ctaPressed]}
          >
            <Text style={styles.ctaText}>{t('nameSetupLink')}</Text>
          </Pressable>
        </View>
      ) : !anyEnabled ? (
        <FriendsEmptyState
          mood="suy-nghi"
          size={112}
          title={t('allOffTitle')}
          action={
            <View style={styles.emptyAction}>
              <Text style={styles.emptyBody}>{t('allOffBody')}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => open('/ban-be')}
                style={({ pressed }) => [styles.cta, pressed && styles.ctaPressed]}
              >
                <Text style={styles.ctaText}>{t('backFriends')}</Text>
              </Pressable>
            </View>
          }
        />
      ) : (
        <View style={styles.stack}>
          {anyFlagOn && data.friends.length === 0 ? (
            <FriendsEmptyState
              mood="chao"
              size={112}
              title={t('emptyTitle')}
              action={
                <View style={styles.emptyAction}>
                  <Text style={styles.emptyBody}>{t('emptyBody')}</Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => open('/ban-be/tim')}
                    style={({ pressed }) => [styles.cta, pressed && styles.ctaPressed]}
                  >
                    <Text style={styles.ctaText}>{t('findFriends')}</Text>
                  </Pressable>
                </View>
              }
            />
          ) : null}

          {challengeOn ? (
            data.friends.length > 0 ? (
              <View testID="compete-challenge" style={styles.section}>
                <Text style={styles.note}>{t('howChallenge')}</Text>
                <ChallengePanel friends={data.friends} />
              </View>
            ) : (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{t('challengeTitle')}</Text>
                <Text style={styles.note}>{t('howChallenge')}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => open('/ban-be/tim')}
                  style={({ pressed }) => [styles.quietBtn, pressed && styles.pressedSoft]}
                >
                  <Text style={styles.quietBtnText}>{t('findFriends')}</Text>
                </Pressable>
              </View>
            )
          ) : null}

          {eventsOn ? (
            data.friends.length > 0 ? (
              <View testID="compete-events" style={styles.section}>
                <Text style={styles.note}>{t('howEvents')}</Text>
                <PrivateEventsPanel sharingEnabled={isEventSharingEnabled(canMessage, resolved)} />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => open('/tin-nhan')}
                  style={({ pressed }) => [styles.quietBtn, pressed && styles.pressedSoft]}
                >
                  <Text style={styles.quietBtnText}>{t('openMessages')}</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{t('eventsTitle')}</Text>
                <Text style={styles.note}>{t('howEvents')}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => open('/tin-nhan')}
                  style={({ pressed }) => [styles.quietBtn, pressed && styles.pressedSoft]}
                >
                  <Text style={styles.quietBtnText}>{t('openMessages')}</Text>
                </Pressable>
              </View>
            )
          ) : null}

          {showVerifiedXp ? (
            diligenceOn && data.friends.length > 0 ? (
              <View testID="compete-verified-xp" style={styles.section}>
                <Text style={styles.note}>{t('howXp')}</Text>
                <ConnectedVerifiedXp name={data.displayName} friends={data.friends} enabled />
              </View>
            ) : data.verifiedXpShared ? (
              <View testID="compete-verified-xp" style={styles.section}>
                {diligenceOn ? <Text style={styles.note}>{t('howXp')}</Text> : null}
                <ConnectedVerifiedXp name={data.displayName} friends={data.friends} enabled={diligenceOn} />
              </View>
            ) : (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{t('xpTitle')}</Text>
                <Text style={styles.note}>{t('howXp')}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => open('/')}
                  style={({ pressed }) => [styles.quietBtn, pressed && styles.pressedSoft]}
                >
                  <Text style={styles.quietBtnText}>{t('openLesson')}</Text>
                </Pressable>
              </View>
            )
          ) : null}

          {showDiligence ? (
            diligenceOn && data.friends.length > 0 ? (
              <View testID="compete-diligence" style={styles.section}>
                <Text style={styles.note}>{t('howStreak')}</Text>
                <DiligencePanel friends={data.friends} enabled />
              </View>
            ) : data.diligenceShared && data.friends.length > 0 ? (
              <View testID="compete-diligence" style={styles.section}>
                <DiligencePanel friends={data.friends} enabled={false} />
              </View>
            ) : diligenceOn ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{t('streakTitle')}</Text>
                <Text style={styles.note}>{t('howStreak')}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => open('/ban-be/tim')}
                  style={({ pressed }) => [styles.quietBtn, pressed && styles.pressedSoft]}
                >
                  <Text style={styles.quietBtnText}>{t('findFriends')}</Text>
                </Pressable>
              </View>
            ) : null
          ) : null}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: theme.colors.canvas },
  content: { paddingHorizontal: 13, paddingTop: 14, paddingBottom: 24 },
  backWrap: { marginBottom: 13 },
  stack: { gap: 10 },
  section: { gap: 10 },
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 13,
    gap: 10,
  },
  cardTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 24,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 20,
    includeFontPadding: false,
    color: theme.colors.inkMuted,
  },
  cta: {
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
  },
  ctaPressed: { transform: [{ translateY: 2 }], boxShadow: `0 1px 0 ${theme.colors.btnEdge}` },
  ctaText: { fontFamily: theme.fonts.display, fontSize: 17, color: theme.colors.accentInk, includeFontPadding: false },
  quietBtn: {
    width: '100%',
    minHeight: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quietBtnText: { fontFamily: theme.fonts.display, fontSize: 15, color: theme.colors.ink, includeFontPadding: false },
  emptyAction: { width: '100%', gap: 10, alignItems: 'center' },
  emptyBody: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.inkSoft,
    textAlign: 'center',
  },
  pressedSoft: { backgroundColor: theme.colors.surface2 },
});
