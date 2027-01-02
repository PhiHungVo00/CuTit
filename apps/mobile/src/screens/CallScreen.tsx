import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { avatarLetter, CallCtl, CallStage } from '../call/CallStage';
import { useTrialCall, type CallTarget } from '../call/useTrialCall';
import { CallSelfPreview, RemoteCallVideo } from '../call/CallVideo';
import { ReportForm } from '../friends/ReportForm';
import { socialCallMessages, socialFullMessages } from '../i18n/social';
import { shellFullMessages, spotlightMessages } from '../i18n/shell';
import { useUiLanguage } from '../i18n';
import { DetailButton } from '../more/DetailParts';
import { MoreZoneHeader } from '../more/MoreParts';
import { PrimaryButton, QuietButton } from '../more/WebControls';
import { theme } from '../theme';
import { AppKeyboardAvoidingScrollView } from '../ui/AppKeyboardAvoidingView';

type CallStatus = ReturnType<typeof useTrialCall>['status'];

const ACTIVE_STATUSES: readonly CallStatus[] = [
  'calling',
  'ringing',
  'connecting',
  'connected',
];

type CallScreenProps = { target?: CallTarget; onBack?(): void; insets?: EdgeInsets };

export function CallScreen({ target, onBack, insets }: CallScreenProps = {}) {
  const call = useTrialCall(target);
  const stage = call.status === 'prepare' || ACTIVE_STATUSES.includes(call.status);
  return (
    <View style={[styles.callRoot, !stage && { paddingTop: insets?.top, paddingBottom: insets?.bottom }]}>
      <CallScreenContent target={target} onBack={onBack} insets={insets} call={call} />
    </View>
  );
}

function CallScreenContent({ target, onBack, insets, call }: CallScreenProps & {
  call: ReturnType<typeof useTrialCall>;
}) {
  const tc = socialCallMessages.useT();
  const tf = socialFullMessages.useT();
  const ts = shellFullMessages.useT();
  const tsp = spotlightMessages.useT();
  const lang = useUiLanguage();
  const [reportingCall, setReportingCall] = useState(false);
  const STATUS_LABELS: Record<CallStatus, string> = {
    'signed-out': lang === 'en' ? 'Not signed in' : 'Chưa đăng nhập',
    loading: lang === 'en' ? 'Loading friends…' : 'Đang tải danh sách bạn…',
    ready: lang === 'en' ? 'Ready to call' : 'Sẵn sàng gọi',
    prepare: lang === 'en' ? 'Ready to call' : 'Sẵn sàng gọi',
    calling: lang === 'en' ? 'Calling…' : 'Đang gọi…',
    ringing: tc('call.incoming'),
    connecting: tc('call.connecting'),
    connected: tc('call.active'),
    denied: tc('call.deniedTitle'),
    ended: tc('call.endedHangup'),
    error: tc('call.endedError'),
  };
  const {
    status,
    detail,
    friends,
    peerName,
    peerId,
    lastCallId,
    muted,
    camOn,
    camAvailable,
    speaker,
    listenOnly,
    relayOff,
    streams,
    localStream,
    frontCamera,
    video,
    refresh,
    startCall,
    accept,
    begin,
    switchToVideo,
    decline,
    hangUp,
    toggleMute,
    toggleCamera,
    switchCamera,
    toggleSpeaker,
  } = call;

  const connected = status === 'connected';
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  useEffect(() => {
    setElapsedSeconds(0);
    if (!connected) return;
    const startedAt = Date.now();
    const timer = setInterval(() => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [connected, lastCallId]);

  const stageInsets = {
    topInset: insets?.top,
    bottomInset: insets?.bottom,
    leftInset: insets?.left,
    rightInset: insets?.right,
  };

  if (status === 'prepare') {
    const trimmedPeerName = peerName?.trim();
    const prepareLabel = tc(video ? 'call.prepareVideo' : 'call.prepareVoice');
    const displayName = trimmedPeerName || prepareLabel;
    const canSwitchToVideo = !video && Boolean(target?.conversationId);
    return (
      <CallStage
        {...stageInsets}
        title={displayName}
        status={trimmedPeerName ? prepareLabel : undefined}
        statusTestID="call-status"
        avatar={displayName}
        avatarId={peerId}
        blue={Boolean(target?.callId)}
        onBack={onBack}
        backLabel={tc('call.back')}
        bar={
          <>
            {canSwitchToVideo ? (
              <CallCtl
                testID="call-prepare-to-video"
                icon="video"
                caption={tc('call.toVideo')}
                accessibilityLabel={tc('call.toVideo')}
                onPress={switchToVideo}
              />
            ) : (
              <CallCtl
                icon="back"
                caption={tc('call.back')}
                accessibilityLabel={tc('call.back')}
                onPress={onBack ?? refresh}
              />
            )}
            <CallCtl
              testID="call-prepare-start"
              tone="go"
              icon={video ? 'video' : 'phone'}
              caption={tc(target?.callId ? 'call.join' : 'call.start')}
              accessibilityLabel={tc(target?.callId ? 'call.join' : 'call.start')}
              onPress={() => begin(false)}
            />
          </>
        }
      >
        <Text testID="call-prepare-rationale" style={styles.rationale}>
          {tc(video ? 'call.rationaleCam' : 'call.rationaleMic')}
        </Text>
      </CallStage>
    );
  }

  if (status === 'denied') {
    return (
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.endedContent}
        keyboardShouldPersistTaps="handled"
      >
        <MoreZoneHeader zone="friends" eyebrow={tf('frame.eyebrow')} title={tc('call.deniedTitle')} marginBottom={0} />
        <Text testID="call-denied-body" accessibilityRole="alert" style={styles.endedNotice}>
          {tc('call.deniedBody')}
        </Text>
        <PrimaryButton
          testID="call-open-settings"
          fullWidth
          label={tc('call.openSettings')}
          onPress={() => void Linking.openSettings().catch(() => undefined)}
        />
        <QuietButton
          testID="call-try-again"
          fullWidth
          label={tc('call.tryAgain')}
          onPress={() => begin(false)}
        />
        <QuietButton
          testID="call-listen-only"
          fullWidth
          label={tc('call.listenOnly')}
          onPress={() => begin(true)}
        />
        {onBack ? <QuietButton fullWidth label={tc('call.back')} onPress={onBack} /> : null}
      </ScrollView>
    );
  }

  const isActiveCall = ACTIVE_STATUSES.includes(status);

  if (isActiveCall) {
    const displayName = peerName?.trim() || (lang === 'en' ? 'Friends' : 'Bạn bè');
    const isIncoming = status === 'ringing';
    const showVideo = video && !isIncoming;
    const remoteVideo = showVideo ? Object.entries(streams).filter(([, stream]) => stream.getVideoTracks().length > 0) : [];
    const statusLabel = connected
      ? `${String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:${String(elapsedSeconds % 60).padStart(2, '0')}`
      : isIncoming
        ? tc(video ? 'call.incomingKindVideo' : 'call.incomingKindVoice')
        : STATUS_LABELS[status];
    const canSwitchToVideo = !video && !camAvailable && Boolean(target?.conversationId);
    const canFlip = showVideo && camAvailable && camOn;

    const controls = isIncoming ? (
      <>
        <CallCtl
          testID="call-decline"
          tone="no"
          icon="phone"
          hang
          caption={tc('call.decline')}
          accessibilityLabel={tc('call.decline')}
          onPress={decline}
        />
        <CallCtl
          testID="call-accept"
          tone="go"
          icon="phone"
          caption={tc('call.accept')}
          accessibilityLabel={tc('call.accept')}
          onPress={accept}
        />
      </>
    ) : (
      <>
        <CallCtl
          testID="call-mute"
          tone={muted ? 'on' : 'neutral'}
          selected={muted}
          icon={muted ? 'micOff' : 'mic'}
          accessibilityLabel={tc(muted ? 'call.unmute' : 'call.mute')}
          onPress={toggleMute}
        />
        <CallCtl
          testID="call-speaker"
          tone={speaker ? 'on' : 'neutral'}
          selected={speaker}
          icon="speaker"
          accessibilityLabel={tc('call.speaker')}
          onPress={toggleSpeaker}
        />
        {showVideo ? (
          <CallCtl
            testID="call-camera"
            disabled={!camAvailable}
            tone={camOn || !camAvailable ? 'neutral' : 'on'}
            selected={camOn && camAvailable}
            icon={camOn && camAvailable ? 'video' : 'videoOff'}
            accessibilityLabel={tc(camOn && camAvailable ? 'call.camOff' : 'call.camOn')}
            onPress={toggleCamera}
          />
        ) : (
          <CallCtl
            testID="call-to-video"
            disabled={!canSwitchToVideo}
            icon={canSwitchToVideo ? 'video' : 'videoOff'}
            accessibilityLabel={tc('call.toVideo')}
            onPress={switchToVideo}
          />
        )}
        <CallCtl
          testID="call-hangup"
          tone="no"
          icon="phone"
          hang
          accessibilityLabel={tc('call.hangup')}
          onPress={hangUp}
        />
      </>
    );
    const badges = listenOnly || relayOff ? (
      <>
        {listenOnly ? (
          <Text testID="call-listen-only-badge" accessibilityRole="text" style={styles.badgeLine}>
            {tc('call.listenOnlyBadge')}
          </Text>
        ) : null}
        {relayOff ? (
          <Text testID="call-relay-off" accessibilityRole="alert" style={styles.badgeLine}>
            {tc('call.relayOff')}
          </Text>
        ) : null}
      </>
    ) : null;

    return (
      <CallStage
        {...stageInsets}
        title={displayName}
        status={statusLabel}
        statusTestID="call-status"
        detail={connected ? undefined : detail}
        avatar={remoteVideo.length ? undefined : displayName}
        avatarId={peerId}
        blue={isIncoming}
        ring={!connected}
        onBack={onBack || showVideo ? hangUp : undefined}
        backLabel={tsp('back')}
        onFlip={canFlip ? switchCamera : undefined}
        flipLabel={tc('call.flipCam')}
        background={remoteVideo.length ? <RemoteCallVideo streams={remoteVideo} /> : undefined}
        preview={showVideo && camOn && localStream ? <CallSelfPreview stream={localStream} mirror={frontCamera} /> : undefined}
        accessibilityRole={isIncoming ? 'alert' : undefined}
        accessibilityLabel={isIncoming ? tc('call.incoming') : undefined}
        badges={badges}
        bar={controls}
      />
    );
  }

  if ((status === 'ended' || status === 'error') && (target || lastCallId)) {
    return (
      <AppKeyboardAvoidingScrollView
        iosPadding={false}
        style={styles.scroll}
        contentContainerStyle={styles.endedContent}
        keyboardShouldPersistTaps="handled"
      >
        <MoreZoneHeader zone="friends" eyebrow={tf('frame.eyebrow')} title={tc('call.title')} marginBottom={0} />
        <Text testID="call-status" accessibilityRole="text" accessibilityLiveRegion="polite" style={styles.endedNotice}>
          {detail || STATUS_LABELS[status]}
        </Text>
        {lastCallId && reportingCall ? (
          <ReportForm
            key={lastCallId}
            target={{
              type: 'call',
              callId: lastCallId,
              reportedUserId: peerId ?? undefined,
              name: peerName?.trim() || tc('call.title'),
            }}
            onClose={() => setReportingCall(false)}
          />
        ) : (
          <>
            <PrimaryButton fullWidth label={tc('call.back')} onPress={onBack ?? refresh} />
            {lastCallId && (
              <QuietButton fullWidth testID="call-report-open" label={tf('safety.reportCall')}
                onPress={() => setReportingCall(true)} />
            )}
          </>
        )}
      </AppKeyboardAvoidingScrollView>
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
  callRoot: { flex: 1 },
  endedContent: { paddingTop: 14, paddingHorizontal: 13, paddingBottom: 24, gap: 13 },
  rationale: {
    maxWidth: 320,
    textAlign: 'center',
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkSoft,
    paddingHorizontal: 12,
  },
  badgeLine: {
    maxWidth: 320,
    textAlign: 'center',
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12.5,
    lineHeight: 18,
    color: theme.colors.ink,
    backgroundColor: theme.colors.surface2,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  endedNotice: {
    borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12,
    backgroundColor: theme.colors.surface2, color: theme.colors.ink,
    fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 22, includeFontPadding: false,
  },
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
});
