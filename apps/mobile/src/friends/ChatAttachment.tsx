import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { gatewayBaseUrl } from '@vietlearning/api-client';
import type { Message } from '@vietlearning/contracts/api/chat-social';
import { playRemoteAudio, stopSample } from '../audio/playSample';
import { socialFullMessages } from '../i18n/social';
import { DetailButton, DetailText } from '../more/DetailParts';
import { theme } from '../theme';
import { social } from './SocialRoutes';

type Attachment = NonNullable<Message['attachment']>;
type Signed = { url: string; expiresAt?: string };

/** Làm mới URL ký sớm hơn hạn 20 giây (khớp web `AttachmentView.tsx`, URL sống 5 phút). */
const REFRESH_BEFORE_MS = 20_000;
const FALLBACK_BARS = Array.from({ length: 24 }, () => 40);

const fmtDuration = (ms: number) => {
  const safe = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
};

function resolveUrl(url: string): string {
  return url.startsWith('/') ? gatewayBaseUrl() + url : url;
}

/**
 * Tin thoại: nút Phát/Tạm dừng, hình sóng, thời lượng và tiến độ phát.
 * URL ký mới được giữ chờ cho tới khi dừng để không làm ngắt tiếng đang phát.
 */
function VoiceBubble({
  url,
  durationMs = 0,
  waveform = [],
}: {
  url: string;
  durationMs?: number;
  waveform?: number[];
}) {
  const t = socialFullMessages.useT();
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [playFailed, setPlayFailed] = useState(false);
  const activeUrl = useRef(url);
  const pendingUrl = useRef<string | null>(null);
  const playingRef = useRef(false);
  const startedAt = useRef(0);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const alive = useRef(true);

  const clearTimer = () => {
    if (timer.current !== undefined) {
      clearInterval(timer.current);
      timer.current = undefined;
    }
  };

  useEffect(() => {
    if (!playingRef.current) activeUrl.current = url;
    else pendingUrl.current = url;
  }, [url]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimer();
      if (playingRef.current) {
        playingRef.current = false;
        stopSample();
      }
    };
  }, []);

  const stop = useCallback((resetPos: boolean) => {
    clearTimer();
    playingRef.current = false;
    if (pendingUrl.current) {
      activeUrl.current = pendingUrl.current;
      pendingUrl.current = null;
    }
    if (!alive.current) return;
    setPlaying(false);
    if (resetPos) setPos(0);
  }, []);

  const toggle = () => {
    if (playingRef.current) {
      stopSample();
      stop(false);
      return;
    }
    setPlayFailed(false);
    setPos(0);
    playingRef.current = true;
    startedAt.current = Date.now();
    setPlaying(true);
    clearTimer();
    timer.current = setInterval(() => {
      if (!playingRef.current || !alive.current) return;
      const elapsed = Date.now() - startedAt.current;
      setPos(durationMs > 0 ? Math.min(durationMs, elapsed) : elapsed);
    }, 100);
    void playRemoteAudio(activeUrl.current).then(
      () => {
        if (playingRef.current) stop(true);
      },
      () => {
        if (!alive.current) return;
        stop(true);
        setPlayFailed(true);
      },
    );
  };

  const frac = durationMs > 0 ? Math.min(1, pos / durationMs) : 0;
  const bars = waveform.length ? waveform : FALLBACK_BARS;

  return (
    <View style={styles.voiceWrap}>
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
          accessible={false}
          style={styles.waveform}
        >
          {bars.map((v, i) => {
            const pct = Math.max(8, Math.min(100, (v / 255) * 100));
            const active = i / bars.length <= frac;
            return (
              <View
                key={i}
                style={[
                  styles.bar,
                  { height: `${pct}%`, opacity: active ? 1 : 0.4 },
                ]}
              />
            );
          })}
        </View>
        <Text testID="voice-bubble-duration" style={styles.duration}>
          {fmtDuration(playing || pos > 0 ? pos : durationMs)}
        </Text>
      </View>
      {playFailed ? <DetailText>{t('media.loadFail')}</DetailText> : null}
    </View>
  );
}

/**
 * Ảnh / tin thoại trong tin nhắn: tự làm mới URL ký trước khi hết hạn 20 giây;
 * ảnh lỗi tải (URL hết hạn) thì xin URL mới đúng một lần trước khi hiện nút thử lại.
 */
export function ChatAttachment({ attachment }: { attachment: Attachment }) {
  const t = socialFullMessages.useT();
  const { id, media, width = 240, height = 180, durationMs, waveform } = attachment;
  const [signed, setSigned] = useState<Signed | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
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
      <View accessibilityRole="alert" style={styles.errorBox}>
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
          isImage
            ? { width: Math.min(220, width), aspectRatio: width / height }
            : { width: 200, height: 44 },
        ]}
      />
    );
  }

  if (isImage) {
    return (
      <Image
        accessibilityLabel={t('media.imageAlt')}
        source={{ uri: signed.url }}
        style={{ width: Math.min(220, width), aspectRatio: width / height, borderRadius: 12 }}
        resizeMode="contain"
        onLoad={() => {
          imgRetried.current = false;
        }}
        onError={() => {
          if (imgRetried.current) {
            setFailed(true);
            setSigned(null);
            return;
          }
          imgRetried.current = true;
          void load();
        }}
      />
    );
  }

  return <VoiceBubble url={signed.url} durationMs={durationMs} waveform={waveform} />;
}

const styles = StyleSheet.create({
  voiceWrap: { gap: 4 },
  voiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 200,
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
  waveform: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 32,
    gap: 1.5,
  },
  bar: {
    width: 3,
    borderRadius: 99,
    backgroundColor: theme.colors.ink,
  },
  duration: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    color: theme.colors.inkSoft,
    flexShrink: 0,
  },
  errorBox: { gap: 6, alignItems: 'flex-start' },
  placeholder: {
    borderRadius: 12,
    backgroundColor: theme.colors.surface2,
  },
});
