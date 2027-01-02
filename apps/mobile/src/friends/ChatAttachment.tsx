import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { gatewayBaseUrl } from '@vietlearning/api-client';
import type { Message } from '@vietlearning/contracts/api/chat-social';
import {
  getRemoteAudioPosition,
  isPlaybackInterrupted,
  pauseRemoteAudio,
  playRemoteAudio,
  resumeRemoteAudio,
  seekRemoteAudio,
  stopSample,
  supportsRemotePlaybackControls,
} from '../audio/playSample';
import { socialFullMessages } from '../i18n/social';
import { DetailButton, DetailText } from '../more/DetailParts';
import { theme } from '../theme';
import { social } from './SocialRoutes';

type Attachment = NonNullable<Message['attachment']>;
type Signed = { url: string; expiresAt?: string };

/** Làm mới URL ký sớm hơn hạn 20 giây (khớp web `AttachmentView.tsx`, URL sống 5 phút). */
const REFRESH_BEFORE_MS = 20_000;
const FALLBACK_BARS = Array.from({ length: 24 }, () => 40);
const POLL_INTERVAL_MS = 150;

const fmtDuration = (ms: number) => {
  const safe = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
};

const clampMs = (ms: number, maxMs: number) =>
  Math.max(0, maxMs > 0 ? Math.min(maxMs, ms) : ms);

const seekStepMs = (durationMs: number) => (durationMs >= 10_000 ? 5_000 : 1_000);

const calcSeekMs = (x: number, width: number, durationMs: number) => {
  if (!Number.isFinite(x) || width <= 0 || durationMs <= 0) return 0;
  return Math.round(Math.max(0, Math.min(1, x / width)) * durationMs);
};

const hasRemoteControls = () =>
  typeof supportsRemotePlaybackControls === 'function' && supportsRemotePlaybackControls();

const isInterrupted = (error: unknown) =>
  typeof isPlaybackInterrupted === 'function' && isPlaybackInterrupted(error);

function resolveUrl(url: string): string {
  return url.startsWith('/') ? gatewayBaseUrl() + url : url;
}

/**
 * Tin thoại: nút Phát/Tạm dừng, phát tiếp đúng chỗ, tua trên hình sóng (kèm TalkBack/VoiceOver),
 * thời lượng và vị trí thật từ module phát native.
 * URL ký mới được giữ chờ cho tới khi dừng để không làm ngắt tiếng đang phát.
 */
function VoiceBubble({
  url,
  durationMs = 0,
  waveform = [],
  mine = false,
}: {
  url: string;
  durationMs?: number;
  waveform?: number[];
  mine?: boolean;
}) {
  const t = socialFullMessages.useT();
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [nativeDuration, setNativeDuration] = useState(0);
  const [playFailed, setPlayFailed] = useState(false);

  const totalDurationMs = nativeDuration > 0 ? nativeDuration : durationMs;
  const canSeek = totalDurationMs > 0 && hasRemoteControls();

  const activeUrl = useRef(url);
  const pendingUrl = useRef<string | null>(null);
  const playingRef = useRef(false);
  const loadedRef = useRef(false);
  const posRef = useRef(0);
  const durationRef = useRef(totalDurationMs);
  durationRef.current = totalDurationMs;
  const waveformWidth = useRef(0);
  const scrubbingRef = useRef(false);
  const seekVersion = useRef(0);
  const playTurn = useRef(0);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const alive = useRef(true);

  const stopPolling = useCallback(() => {
    if (timer.current !== undefined) {
      clearInterval(timer.current);
      timer.current = undefined;
    }
  }, []);

  const applyPendingUrl = useCallback(() => {
    if (pendingUrl.current) {
      activeUrl.current = pendingUrl.current;
      pendingUrl.current = null;
    }
  }, []);

  const startPolling = useCallback(() => {
    stopPolling();
    const poll = () => {
      if (!alive.current || !playingRef.current || scrubbingRef.current) return;
      const turn = playTurn.current;
      const sv = seekVersion.current;
      void getRemoteAudioPosition()
        .then(info => {
          if (!alive.current || !playingRef.current || scrubbingRef.current) return;
          if (playTurn.current !== turn || seekVersion.current !== sv || !info) return;
          if (info.durationMs > 0) {
            durationRef.current = info.durationMs;
            setNativeDuration(prev => (prev === info.durationMs ? prev : info.durationMs));
          }
          const dur = info.durationMs > 0 ? info.durationMs : durationRef.current;
          const nextPos = clampMs(info.positionMs, dur);
          posRef.current = nextPos;
          setPos(nextPos);
        })
        .catch(() => undefined);
    };
    timer.current = setInterval(poll, POLL_INTERVAL_MS);
  }, [stopPolling]);

  useEffect(() => {
    if (url === activeUrl.current) return;
    if (playingRef.current) {
      pendingUrl.current = url;
    } else if (loadedRef.current) {
      // Đang tạm dừng với URL sắp hết hạn: giải phóng player cũ, giữ `posRef`
      // để lần bấm Phát tiếp theo nạp URL mới và tua lại đúng chỗ.
      activeUrl.current = url;
      pendingUrl.current = null;
      loadedRef.current = false;
      playTurn.current += 1;
      stopSample();
    } else {
      activeUrl.current = url;
      pendingUrl.current = null;
    }
  }, [url]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stopPolling();
      if (playingRef.current || loadedRef.current) {
        playingRef.current = false;
        loadedRef.current = false;
        playTurn.current += 1;
        stopSample();
      }
    };
  }, [stopPolling]);

  const startFreshPlayback = useCallback((initialMs: number) => {
    const hasControls = hasRemoteControls();
    const dur = durationRef.current;
    const startAtMs = hasControls && initialMs > 0 && (dur <= 0 || initialMs < dur) ? initialMs : 0;
    const turn = ++playTurn.current;
    posRef.current = startAtMs;
    setPos(startAtMs);
    setPlayFailed(false);
    playingRef.current = true;
    loadedRef.current = hasControls;
    setPlaying(true);
    if (hasControls) startPolling();
    const playingPromise =
      startAtMs > 0
        ? playRemoteAudio(activeUrl.current, { startAtMs })
        : playRemoteAudio(activeUrl.current);
    void playingPromise.then(
      () => {
        if (playTurn.current !== turn) return;
        stopPolling();
        playingRef.current = false;
        loadedRef.current = false;
        applyPendingUrl();
        if (!alive.current) return;
        setPlaying(false);
        posRef.current = 0;
        setPos(0);
      },
      (error: unknown) => {
        if (playTurn.current !== turn) return;
        stopPolling();
        playingRef.current = false;
        loadedRef.current = false;
        applyPendingUrl();
        if (!alive.current) return;
        setPlaying(false);
        if (!isInterrupted(error)) {
          posRef.current = 0;
          setPos(0);
          setPlayFailed(true);
        }
      },
    );
  }, [applyPendingUrl, startPolling, stopPolling]);

  const commitSeek = useCallback((targetMs: number) => {
    const clamped = clampMs(targetMs, durationRef.current);
    seekVersion.current += 1;
    posRef.current = clamped;
    setPos(clamped);
    if (loadedRef.current && hasRemoteControls()) {
      void seekRemoteAudio(clamped).catch(() => undefined);
    }
  }, []);

  const previewSeek = useCallback((targetMs: number) => {
    const clamped = clampMs(targetMs, durationRef.current);
    seekVersion.current += 1;
    posRef.current = clamped;
    setPos(clamped);
  }, []);

  const seekFromX = useCallback((x: number, commit: boolean) => {
    if (!canSeek) return;
    const targetMs = calcSeekMs(x, waveformWidth.current, durationRef.current);
    scrubbingRef.current = !commit;
    if (commit) commitSeek(targetMs);
    else previewSeek(targetMs);
  }, [canSeek, commitSeek, previewSeek]);

  const handleAccessibilityAction = useCallback((event: AccessibilityActionEvent) => {
    if (!canSeek) return;
    const step = seekStepMs(durationRef.current);
    if (event.nativeEvent.actionName === 'increment') {
      commitSeek(posRef.current + step);
    } else if (event.nativeEvent.actionName === 'decrement') {
      commitSeek(posRef.current - step);
    }
  }, [canSeek, commitSeek]);

  const toggle = () => {
    const hasControls = hasRemoteControls();
    if (playingRef.current) {
      stopPolling();
      playingRef.current = false;
      setPlaying(false);
      if (!hasControls) {
        loadedRef.current = false;
        playTurn.current += 1;
        applyPendingUrl();
        posRef.current = 0;
        setPos(0);
        stopSample();
        return;
      }
      if (pendingUrl.current) {
        applyPendingUrl();
        loadedRef.current = false;
        playTurn.current += 1;
        stopSample();
        return;
      }
      const turn = playTurn.current;
      const sv = seekVersion.current;
      void pauseRemoteAudio().then(
        paused => {
          if (!paused) {
            if (loadedRef.current && !playingRef.current && playTurn.current === turn) {
              loadedRef.current = false;
            }
            return;
          }
          void getRemoteAudioPosition()
            .then(info => {
              if (!alive.current || !info || playingRef.current || scrubbingRef.current) return;
              if (playTurn.current !== turn || seekVersion.current !== sv) return;
              if (info.durationMs > 0) {
                durationRef.current = info.durationMs;
                setNativeDuration(prev => (prev === info.durationMs ? prev : info.durationMs));
              }
              const dur = info.durationMs > 0 ? info.durationMs : durationRef.current;
              const nextPos = clampMs(info.positionMs, dur);
              posRef.current = nextPos;
              setPos(nextPos);
            })
            .catch(() => undefined);
        },
        () => {
          if (loadedRef.current && !playingRef.current && playTurn.current === turn) {
            loadedRef.current = false;
          }
        },
      );
      return;
    }

    if (hasControls && loadedRef.current) {
      const dur = durationRef.current;
      const restartFromZero = dur > 0 && posRef.current >= dur;
      if (restartFromZero) {
        commitSeek(0);
      }
      setPlayFailed(false);
      playingRef.current = true;
      setPlaying(true);
      startPolling();
      const turn = playTurn.current;
      void resumeRemoteAudio().then(
        resumed => {
          if (!alive.current || playTurn.current !== turn || !playingRef.current) return;
          if (!resumed) startFreshPlayback(restartFromZero ? 0 : posRef.current);
        },
        () => {
          if (!alive.current || playTurn.current !== turn || !playingRef.current) return;
          startFreshPlayback(restartFromZero ? 0 : posRef.current);
        },
      );
      return;
    }

    startFreshPlayback(posRef.current);
  };

  const frac = totalDurationMs > 0 ? Math.min(1, pos / totalDurationMs) : 0;
  const bars = waveform.length ? waveform : FALLBACK_BARS;
  const maxSec = Math.max(1, Math.round(totalDurationMs / 1000));
  const nowSec = Math.round(Math.min(pos, totalDurationMs) / 1000);

  return (
    <View
      testID="voice-bubble-container"
      style={[
        styles.voiceWrap,
        styles.mediaBubble,
        mine ? styles.bubbleMine : styles.bubbleTheirs,
        styles.voiceBubble,
      ]}
    >
      <View style={styles.voiceRow}>
        <Pressable
          testID="voice-bubble-toggle"
          accessibilityRole="button"
          accessibilityLabel={playing ? t('media.pause') : t('media.play')}
          accessibilityState={{ selected: playing }}
          onPress={toggle}
          style={({ pressed }) => [styles.playBtn, pressed && styles.playBtnPressed]}
        >
          <Text accessible={false} style={styles.playGlyph}>
            {playing ? '❚❚' : '▶'}
          </Text>
        </Pressable>
        <View
          testID="voice-bubble-waveform"
          accessible={canSeek}
          accessibilityRole={canSeek ? 'adjustable' : undefined}
          accessibilityLabel={canSeek ? t('media.seek') : undefined}
          accessibilityValue={
            canSeek
              ? {
                  min: 0,
                  max: maxSec,
                  now: nowSec,
                  text: `${fmtDuration(pos)} / ${fmtDuration(totalDurationMs)}`,
                }
              : undefined
          }
          accessibilityActions={
            canSeek ? [{ name: 'increment' }, { name: 'decrement' }] : undefined
          }
          onAccessibilityAction={handleAccessibilityAction}
          onLayout={event => {
            waveformWidth.current = event.nativeEvent.layout.width;
          }}
          onStartShouldSetResponder={() => canSeek}
          onMoveShouldSetResponder={() => canSeek}
          onResponderTerminationRequest={() => false}
          onResponderGrant={event => seekFromX(event.nativeEvent.locationX, false)}
          onResponderMove={event => seekFromX(event.nativeEvent.locationX, false)}
          onResponderRelease={event => seekFromX(event.nativeEvent.locationX, true)}
          onResponderTerminate={() => {
            if (!canSeek) return;
            scrubbingRef.current = false;
            commitSeek(posRef.current);
          }}
          style={styles.waveformTouch}
        >
          <View style={styles.waveformBars} pointerEvents="none">
            {bars.map((v, i) => {
              const pct = Math.max(12, Math.min(100, (v / 255) * 100));
              const active = i / bars.length <= frac;
              return (
                <View
                  key={i}
                  style={[
                    styles.bar,
                    { height: `${pct}%`, opacity: active ? 0.94 : 0.33 },
                  ]}
                />
              );
            })}
          </View>
        </View>
        <Text testID="voice-bubble-duration" style={styles.duration}>
          {fmtDuration(playing || pos > 0 ? pos : totalDurationMs)}
        </Text>
      </View>
      {playFailed ? <DetailText>{t('media.loadFail')}</DetailText> : null}
    </View>
  );
}

function ImageViewerModal({ uri, onClose }: { uri: string; onClose: () => void }) {
  const t = socialFullMessages.useT();
  const insets = useSafeAreaInsets();
  return (
    <Modal
      transparent
      visible
      statusBarTranslucent
      navigationBarTranslucent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View
        testID="image-viewer-modal"
        accessibilityViewIsModal
        accessibilityLabel={t('media.imageAlt')}
        style={[
          styles.viewerOverlay,
          {
            paddingTop: insets.top + 64,
            paddingRight: insets.right + 16,
            paddingBottom: insets.bottom + 24,
            paddingLeft: insets.left + 16,
          },
        ]}
      >
        <Pressable
          testID="image-viewer-backdrop"
          accessible={false}
          importantForAccessibility="no"
          onPress={onClose}
          style={styles.viewerBackdrop}
        />
        <Image
          testID="image-viewer-image"
          accessibilityLabel={t('media.imageAlt')}
          source={{ uri }}
          style={styles.viewerImage}
          resizeMode="contain"
        />
        <Pressable
          testID="image-viewer-close"
          accessibilityRole="button"
          accessibilityLabel={t('media.close')}
          hitSlop={8}
          onPress={onClose}
          style={({ pressed }) => [
            styles.viewerCloseBtn,
            { top: insets.top + 12, right: insets.right + 12 },
            pressed && styles.playBtnPressed,
          ]}
        >
          <Text accessible={false} style={styles.viewerCloseGlyph}>
            ×
          </Text>
        </Pressable>
      </View>
    </Modal>
  );
}

/**
 * Ảnh / tin thoại trong tin nhắn: tự làm mới URL ký trước khi hết hạn 20 giây;
 * ảnh lỗi tải (URL hết hạn) thì xin URL mới đúng một lần trước khi hiện nút thử lại.
 */
export function ChatAttachment({
  attachment,
  mine = false,
}: {
  attachment: Attachment;
  mine?: boolean;
}) {
  const t = socialFullMessages.useT();
  const { id, media, width = 240, height = 180, durationMs, waveform } = attachment;
  const [signed, setSigned] = useState<Signed | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const imgRetried = useRef(false);
  const alive = useRef(true);
  const inflight = useRef<AbortController | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      inflight.current?.abort();
    };
  }, []);

  const load = useCallback(async () => {
    inflight.current?.abort();
    const controller = new AbortController();
    inflight.current = controller;
    setBusy(true);
    try {
      const res = await social.attachmentUrl(id, controller.signal);
      if (!alive.current || controller.signal.aborted) return;
      setSigned({ url: resolveUrl(res.url), expiresAt: res.expiresAt });
      setFailed(false);
    } catch {
      if (alive.current && !controller.signal.aborted) setFailed(true);
    } finally {
      if (alive.current && inflight.current === controller) {
        inflight.current = null;
        setBusy(false);
      }
    }
  }, [id]);

  useEffect(() => {
    imgRetried.current = false;
    setSigned(null);
    setFailed(false);
    setViewerOpen(false);
    void load();
  }, [id, media, load]);

  useEffect(() => {
    if (!signed?.expiresAt) return;
    const expires = Date.parse(signed.expiresAt);
    if (Number.isNaN(expires)) return;
    const delay = Math.max(0, expires - Date.now() - REFRESH_BEFORE_MS);
    const timer = setTimeout(() => void load(), delay);
    return () => clearTimeout(timer);
  }, [signed, load]);

  const isImage = media === 'image';

  if (failed && !signed) {
    return (
      <View
        accessibilityRole="alert"
        style={[
          styles.errorBox,
          styles.mediaBubble,
          mine ? styles.bubbleMine : styles.bubbleTheirs,
        ]}
      >
        <DetailText>{t('media.loadFail')}</DetailText>
        <DetailButton label={busy ? t('loading') : t('retry')} disabled={busy} onPress={() => void load()} />
      </View>
    );
  }

  if (!signed) {
    return (
      <View
        testID="attachment-loading"
        style={[
          styles.placeholder,
          styles.mediaBubble,
          mine ? styles.bubbleMine : styles.bubbleTheirs,
          isImage
            ? { width: Math.min(220, width), aspectRatio: width / height }
            : { width: 230, height: 54 },
        ]}
      />
    );
  }

  if (isImage) {
    return (
      <>
        <View
          testID="attachment-image-bubble"
          style={[
            styles.mediaBubble,
            styles.picBubble,
            mine ? styles.bubbleMine : styles.bubbleTheirs,
          ]}
        >
          <Pressable
            testID="attachment-image-press"
            accessibilityRole="button"
            accessibilityLabel={t('media.imageAlt')}
            onPress={() => setViewerOpen(true)}
          >
            <Image
              accessibilityLabel={t('media.imageAlt')}
              source={{ uri: signed.url }}
              style={{ width: Math.min(210, width), aspectRatio: width / height, borderRadius: 11 }}
              resizeMode="contain"
              onLoad={() => {
                imgRetried.current = false;
              }}
              onError={() => {
                if (imgRetried.current) {
                  setFailed(true);
                  setSigned(null);
                  setViewerOpen(false);
                  return;
                }
                imgRetried.current = true;
                void load();
              }}
            />
          </Pressable>
        </View>
        {viewerOpen ? (
          <ImageViewerModal uri={signed.url} onClose={() => setViewerOpen(false)} />
        ) : null}
      </>
    );
  }

  return <VoiceBubble url={signed.url} durationMs={durationMs} waveform={waveform} mine={mine} />;
}

const styles = StyleSheet.create({
  mediaBubble: {
    borderRadius: 16,
    overflow: 'hidden',
  },
  bubbleTheirs: {
    backgroundColor: theme.colors.zoneFriends,
    borderBottomLeftRadius: 5,
  },
  bubbleMine: {
    backgroundColor: theme.colors.zoneTrail,
    borderBottomRightRadius: 5,
  },
  picBubble: {
    padding: 5,
  },
  voiceBubble: {
    paddingVertical: 5,
    paddingLeft: 6,
    paddingRight: 11,
  },
  voiceWrap: { gap: 4 },
  voiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minWidth: 208,
    maxWidth: 244,
  },
  playBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  playBtnPressed: { opacity: 0.85 },
  playGlyph: {
    color: theme.colors.accentInk,
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 15,
    includeFontPadding: false,
  },
  waveformTouch: {
    flex: 1,
    height: 44,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  waveformBars: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 32,
    gap: 2,
  },
  bar: {
    flex: 1,
    maxWidth: 4,
    borderRadius: 8,
    backgroundColor: theme.colors.accent,
  },
  duration: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
    color: theme.colors.inkSoft,
    flexShrink: 0,
  },
  errorBox: { gap: 6, alignItems: 'flex-start', paddingHorizontal: 13, paddingVertical: 9 },
  placeholder: {
    opacity: 0.75,
  },
  viewerOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.92)',
  },
  viewerBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  viewerImage: {
    width: '100%',
    height: '100%',
  },
  viewerCloseBtn: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerCloseGlyph: {
    color: '#ffffff',
    fontFamily: theme.fonts.bodyBold,
    fontSize: 24,
    lineHeight: 26,
    includeFontPadding: false,
  },
});
