import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { RTCView } from 'react-native-webrtc';
import { useTrialCall, type CallTarget } from '../call/useTrialCall';
import { socialCallMessages } from '../i18n/social';
import { shellFullMessages, spotlightMessages } from '../i18n/shell';
import { useUiLanguage } from '../i18n';
import { DetailButton } from '../more/DetailParts';
import { theme } from '../theme';

type CallStatus = ReturnType<typeof useTrialCall>['status'];

const ACTIVE_STATUSES: readonly CallStatus[] = [
  'calling',
  'ringing',
  'connecting',
  'connected',
];

function avatarLetter(name: string | null | undefined): string {
  const trimmed = (name ?? '').trim();
  if (!trimmed) {
    return '?';
  }
  const parts = trimmed.split(/\s+/);
  const last = parts[parts.length - 1] ?? trimmed;
  return last.charAt(0).toUpperCase();
}

export function CallScreen({ target, onBack }: { target?: CallTarget; onBack?(): void } = {}) {
  const tc = socialCallMessages.useT();
  const ts = shellFullMessages.useT();
  const tsp = spotlightMessages.useT();
  const lang = useUiLanguage();
  const STATUS_LABELS: Record<CallStatus, string> = {
    'signed-out': lang === 'en' ? 'Not signed in' : 'Chưa đăng nhập',
    loading: lang === 'en' ? 'Loading friends…' : 'Đang tải danh sách bạn…',
    ready: lang === 'en' ? 'Ready to call' : 'Sẵn sàng gọi',
    calling: lang === 'en' ? 'Calling…' : 'Đang gọi…',
    ringing: tc('call.incoming'),
    connecting: tc('call.connecting'),
    connected: tc('call.active'),
    ended: tc('call.endedHangup'),
    error: tc('call.endedError'),
  };
  const {
    status,
    detail,
    friends,
    peerName,
    muted,
    stats,
    streams,
    video,
    refresh,
    startCall,
    accept,
    decline,
    hangUp,
    toggleMute,
  } = useTrialCall(target);

  const isActiveCall = ACTIVE_STATUSES.includes(status);

  if (isActiveCall) {
    const displayName = peerName?.trim() || (lang === 'en' ? 'Friends' : 'Bạn bè');
    const isIncoming = status === 'ringing';

    return (
      <View style={styles.callScreen}>
        <View style={styles.callTop}>
          <View style={styles.statusPill}>
            <Text testID="call-status" style={styles.statusPillText}>
              {STATUS_LABELS[status]}
            </Text>
          </View>
          {detail ? <Text style={styles.callDetail}>{detail}</Text> : null}
        </View>

        <View style={styles.callCenter}>
          {video && Object.entries(streams).map(([id, stream]) => <RTCView key={id}
            streamURL={stream.toURL()} objectFit="cover" style={{ width: '100%', minHeight: 160, flex: 1 }} />)}
          <View style={styles.avatarRing}>
            <View style={styles.avatarLarge}>
              <Text style={styles.avatarLargeText}>
                {avatarLetter(displayName)}
              </Text>
            </View>
          </View>
          <Text style={styles.peerName} numberOfLines={2}>
            {displayName}
          </Text>
          <Text testID="call-stats" style={styles.statsLine}>
            {stats
              ? lang === 'en'
                ? `Sent: ${stats.bytesSent} B · Received: ${stats.bytesReceived} B`
                : `Gửi: ${stats.bytesSent} B · Nhận: ${stats.bytesReceived} B`
              : ''}
          </Text>
        </View>

        <View style={styles.callBar}>
          {isIncoming ? (
            <>
              <View style={styles.controlItem}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={tc('call.decline')}
                  onPress={decline}
                  style={({ pressed }) => [
                    styles.roundBtn,
                    styles.roundBtnDanger,
                    pressed && styles.roundBtnPressed,
                  ]}
                >
                  <Text style={styles.roundBtnTextLight}>{tc('call.decline')}</Text>
                </Pressable>
              </View>
              <View style={styles.controlItem}>
                <Pressable
                  testID="call-accept"
                  accessibilityRole="button"
                  accessibilityLabel={tc('call.accept')}
                  onPress={accept}
                  style={({ pressed }) => [
                    styles.roundBtn,
                    styles.roundBtnAccept,
                    pressed && styles.roundBtnPressed,
                  ]}
                >
                  <Text style={styles.roundBtnTextLight}>{tc('call.accept')}</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <View style={styles.controlItem}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={tc(muted ? 'call.unmute' : 'call.mute')}
                  accessibilityState={{ selected: muted }}
                  onPress={toggleMute}
                  style={({ pressed }) => [
                    styles.roundBtn,
                    muted ? styles.roundBtnMuted : styles.roundBtnNeutral,
                    pressed && styles.roundBtnPressed,
                  ]}
                >
                  <Text
                    style={
                      muted
                        ? styles.roundBtnTextMuted
                        : styles.roundBtnTextDark
                    }
                  >
                    {tc(muted ? 'call.unmute' : 'call.mute')}
                  </Text>
                </Pressable>
              </View>
              <View style={styles.controlItem}>
                <Pressable
                  testID="call-hangup"
                  accessibilityRole="button"
                  accessibilityLabel={tc('call.hangup')}
                  onPress={hangUp}
                  style={({ pressed }) => [
                    styles.roundBtn,
                    styles.roundBtnDanger,
                    pressed && styles.roundBtnPressed,
                  ]}
                >
                  <Text style={styles.roundBtnTextLight}>{tc('call.endShort')}</Text>
                </Pressable>
              </View>
            </>
          )}
        </View>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {onBack && <DetailButton label={tsp('back')} onPress={onBack} />}
      <View
        style={[
          styles.statusBanner,
          status === 'error' && styles.statusBannerError,
        ]}
      >
        <View style={styles.statusTextBlock}>
          <Text
            testID="call-status"
            style={[
              styles.statusTitle,
              status === 'error' && styles.statusTitleError,
            ]}
          >
            {STATUS_LABELS[status]}
          </Text>
          {detail ? (
            <Text
              style={[
                styles.statusDetail,
                status === 'error' && styles.statusDetailError,
              ]}
            >
              {detail}
            </Text>
          ) : null}
        </View>

        {status !== 'loading' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={lang === 'en' ? 'Refresh list' : 'Làm mới danh sách'}
            onPress={refresh}
            style={({ pressed }) => [
              styles.refreshButton,
              pressed && styles.refreshButtonPressed,
            ]}
          >
            <Text style={styles.refreshButtonText}>{lang === 'en' ? 'Refresh' : 'Làm mới'}</Text>
          </Pressable>
        ) : (
          <ActivityIndicator size="small" color={theme.colors.accent} />
        )}
      </View>

      {stats ? (
        <View style={styles.statsCard}>
          <Text style={styles.statsCardLabel}>{lang === 'en' ? 'Last call data usage' : 'Lưu lượng cuộc gọi vừa rồi'}</Text>
          <Text testID="call-stats" style={styles.statsCardValue}>
            {lang === 'en'
              ? `Sent: ${stats.bytesSent} B · Received: ${stats.bytesReceived} B`
              : `Gửi: ${stats.bytesSent} B · Nhận: ${stats.bytesReceived} B`}
          </Text>
        </View>
      ) : null}

      {status === 'signed-out' ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>
            {lang === 'en' ? 'Please sign in first to load your friends and make a call.' : 'Vui lòng đăng nhập ở mục Đăng nhập để tải danh sách bạn và gọi thử.'}
          </Text>
        </View>
      ) : status === 'loading' && friends.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>{lang === 'en' ? 'Loading friends…' : 'Đang tải danh sách bạn…'}</Text>
        </View>
      ) : friends.length > 0 ? (
        <View style={styles.friendsCard}>
          <Text style={styles.sectionTitle}>{ts('tabFriends')}</Text>
          {friends.map((friend, index) => (
            <View
              key={friend.id}
              style={[styles.friendRow, index > 0 && styles.friendRowBorder]}
            >
              <View style={styles.friendAvatar}>
                <Text style={styles.friendAvatarText}>
                  {avatarLetter(friend.name)}
                </Text>
              </View>
              <Text style={styles.friendName} numberOfLines={1}>
                {friend.name}
              </Text>
              <Pressable
                testID={`call-friend-${friend.id}`}
                accessibilityRole="button"
                accessibilityLabel={lang === 'en' ? `Call ${friend.name}` : `Gọi ${friend.name}`}
                onPress={() => startCall(friend.id)}
                style={({ pressed }) => [
                  styles.callFriendBtn,
                  pressed && styles.callFriendBtnPressed,
                ]}
              >
                <Text style={styles.callFriendBtnText}>{lang === 'en' ? 'Call' : 'Gọi'}</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>{lang === 'en' ? 'No friends to call yet.' : 'Chưa có bạn bè để gọi.'}</Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  content: {
    padding: theme.spacing.lg,
    gap: theme.spacing.lg,
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
  },
  statusBannerError: {
    backgroundColor: theme.colors.dangerSoft,
    borderColor: theme.colors.danger,
  },
  statusTextBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  statusTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.heading,
  },
  statusTitleError: {
    color: theme.colors.dangerInk,
  },
  statusDetail: {
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
  },
  statusDetailError: {
    color: theme.colors.dangerInk,
  },
  refreshButton: {
    minHeight: theme.spacing.touchMin,
    minWidth: theme.spacing.touchMin,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshButtonPressed: {
    backgroundColor: theme.colors.surface2,
  },
  refreshButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.accentText,
  },
  statsCard: {
    backgroundColor: theme.colors.zoneFriends,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    gap: 2,
  },
  statsCardLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.inkMuted,
  },
  statsCardValue: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.heading,
  },
  friendsCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.inkMuted,
    paddingBottom: theme.spacing.sm,
  },
  friendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    minHeight: 64,
    paddingVertical: theme.spacing.sm,
  },
  friendRowBorder: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
  },
  friendAvatar: {
    width: 44,
    height: 44,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.zoneFriends,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  friendAvatarText: {
    fontSize: 18,
    fontWeight: '800',
    color: theme.colors.heading,
  },
  friendName: {
    flex: 1,
    minWidth: 0,
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  callFriendBtn: {
    minWidth: 72,
    minHeight: theme.spacing.touchMin,
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.accent,
    borderBottomWidth: 2,
    borderBottomColor: theme.colors.btnEdge,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callFriendBtnPressed: {
    borderBottomWidth: 0,
    transform: [{ translateY: 1 }],
  },
  callFriendBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.accentInk,
  },
  emptyCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.xl,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.inkMuted,
    textAlign: 'center',
  },
  callScreen: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.xl,
    paddingTop: theme.spacing.xl,
    paddingBottom: theme.spacing.xxl,
  },
  callTop: {
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  statusPill: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.xs,
  },
  statusPillText: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.accentText,
  },
  callDetail: {
    fontSize: 13,
    color: theme.colors.inkMuted,
    textAlign: 'center',
  },
  callCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.md,
  },
  avatarRing: {
    width: 144,
    height: 144,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.zoneFriends,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLarge: {
    width: 116,
    height: 116,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surface,
    borderWidth: 2,
    borderColor: theme.colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLargeText: {
    fontSize: 48,
    fontWeight: '800',
    color: theme.colors.heading,
  },
  peerName: {
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '800',
    color: theme.colors.heading,
    textAlign: 'center',
  },
  statsLine: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.inkMuted,
    backgroundColor: theme.colors.sunken,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  callBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.xxl,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.xxl,
    paddingVertical: theme.spacing.lg,
  },
  controlItem: {
    alignItems: 'center',
  },
  roundBtn: {
    width: 84,
    height: 64,
    borderRadius: theme.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.sm,
  },
  roundBtnPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.96 }],
  },
  roundBtnNeutral: {
    backgroundColor: theme.colors.surface2,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
  },
  roundBtnMuted: {
    backgroundColor: theme.colors.ink,
  },
  roundBtnAccept: {
    backgroundColor: theme.colors.accent,
    borderBottomWidth: 3,
    borderBottomColor: theme.colors.btnEdge,
  },
  roundBtnDanger: {
    backgroundColor: theme.colors.danger,
    borderBottomWidth: 3,
    borderBottomColor: theme.colors.dangerInk,
  },
  roundBtnTextLight: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.accentInk,
  },
  roundBtnTextDark: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.heading,
  },
  roundBtnTextMuted: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.surface,
  },
});
