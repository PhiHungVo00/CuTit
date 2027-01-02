import { useEffect, useRef, useState } from 'react';
import { acquireAudio } from '@vietlearning/shared/audio/focus';
import { PauseIcon, PlayIcon } from '../chat/icons';
import { useT } from '../i18n';

const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/** Tin thoại: nút Phát/Tạm dừng, hình sóng (chỉ trang trí), thời lượng. URL ký đổi giữa chừng không làm ngắt tiếng đang phát. */
export function VoiceBubble({ url, durationMs = 0, waveform = [] }: { url: string; durationMs?: number; waveform?: number[] }) {
  const t = useT();
  const audio = useRef<HTMLAudioElement>(null);
  const pendingUrl = useRef<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const hold = useRef<(() => void) | null>(null);
  const free = () => {
    hold.current?.();
    hold.current = null;
  };
  useEffect(() => free, []); // rời màn: trả loa lại cho nhạc nền

  // URL mới (làm mới trước khi hết hạn): đổi ngay nếu đang dừng, đang phát thì đợi tới lúc dừng
  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) a.src = url;
    else pendingUrl.current = url;
  }, [url]);

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) void a.play().catch(() => setPlaying(false));
    else a.pause();
  };
  const frac = durationMs > 0 ? Math.min(1, pos / durationMs) : 0;
  const bars = waveform.length ? waveform : Array.from({ length: 24 }, () => 40);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 9, width: 'min(244px, 70vw)' }}>
      <button
        type="button"
        aria-label={playing ? t('media.pause') : t('media.play')}
        style={{
          display: 'inline-grid',
          placeItems: 'center',
          width: 44,
          height: 44,
          flex: '0 0 44px',
          borderRadius: '50%',
          border: 0,
          background: 'var(--ct-accent)',
          color: 'var(--ct-accent-ink)',
          padding: 0
        }}
        onClick={toggle}
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      <div data-waveform aria-hidden="true" style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, height: 33, color: 'var(--ct-accent)' }}>
        {bars.map((v, i) => (
          <span
            key={i}
            style={{
              display: 'block',
              flex: 1,
              maxWidth: 4,
              height: `${Math.max(16, (v / 255) * 100)}%`,
              borderRadius: 8,
              background: 'currentColor',
              opacity: i / bars.length <= frac ? 0.94 : 0.33
            }}
          />
        ))}
      </div>
      <span style={{ fontSize: 12, fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', color: 'var(--ct-ink-soft)' }}>{fmt(playing || pos > 0 ? pos : durationMs)}</span>
      <audio
        ref={audio}
        preload="none"
        src={url}
        onPlay={() => {
          hold.current ??= acquireAudio('speech');
          setPlaying(true);
        }}
        onPause={() => {
          setPlaying(false);
          free();
          const a = audio.current;
          if (a && pendingUrl.current) {
            const at = a.currentTime;
            a.src = pendingUrl.current;
            a.currentTime = at;
            pendingUrl.current = null;
          }
        }}
        onEnded={() => {
          setPlaying(false);
          free();
          setPos(0);
        }}
        onTimeUpdate={() => setPos((audio.current?.currentTime ?? 0) * 1000)}
      />
    </div>
  );
}
