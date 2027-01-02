import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useT } from '../i18n';
import { MicIcon } from '../chat/icons';
import { computeWaveform as defaultWaveform } from './waveform';
import { createVoiceRecorder, RecorderError, type VoiceRecorder, type VoiceResult } from './voiceRecorder';

/** Vuốt lên quá ngưỡng này (px) thì thả tay sẽ HỦY */
const CANCEL_DRAG = 60;
const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const WAVE_BASE = [10, 18, 13, 26, 20, 12, 29, 22, 14, 24, 31, 17, 11, 25, 19, 15, 28, 21, 13, 22, 16, 11, 20, 14];

const recCardStyle: CSSProperties = {
  order: -1,
  flexBasis: '100%',
  width: '100%',
  borderRadius: 17,
  background: 'var(--ct-danger-soft)',
  padding: '10px 12px',
  color: 'var(--ct-danger-ink)',
  marginBottom: 2
};
const recTopStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 8,
  fontWeight: 600,
  fontSize: 14
};
const recLabelStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8
};
const recDotStyle: CSSProperties = {
  width: 9,
  height: 9,
  borderRadius: '50%',
  flex: '0 0 9px',
  background: 'var(--ct-danger)',
  boxShadow: '0 0 0 3px color-mix(in srgb, var(--ct-danger) 15%, transparent)'
};
const recWaveStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 2,
  height: 33,
  marginTop: 4,
  color: 'var(--ct-danger)'
};
const recActionsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  marginTop: 8
};
const recCancelBtnStyle: CSSProperties = {
  flex: 1,
  minHeight: 44,
  borderRadius: 12,
  border: '1px solid var(--ct-line)',
  background: 'var(--ct-surface)',
  color: 'var(--ct-danger-ink)',
  fontWeight: 600,
  fontSize: 14,
  padding: '0 15px'
};
const recSendBtnStyle: CSSProperties = {
  flex: 1,
  minHeight: 44,
  borderRadius: 12,
  border: 0,
  boxShadow: 'none',
  background: 'var(--ct-accent)',
  color: 'var(--ct-accent-ink)',
  fontWeight: 600,
  fontSize: 14,
  padding: '0 15px'
};
const micBtnStyle = (recording: boolean, cancelling: boolean): CSSProperties => ({
  touchAction: 'none',
  userSelect: 'none',
  width: 44,
  height: 44,
  flex: '0 0 44px',
  borderRadius: '50%',
  border: 0,
  boxShadow: 'none',
  padding: 0,
  display: 'inline-grid',
  placeItems: 'center',
  background: recording ? (cancelling ? 'var(--ct-line)' : 'var(--ct-danger)') : 'var(--ct-surface-2)',
  color: recording ? (cancelling ? 'var(--ct-ink)' : 'var(--ct-accent-ink)') : 'var(--ct-accent)'
});

type Notice = { kind: 'error'; code: 'denied' | 'no_mic' | 'unsupported' | 'failed' } | { kind: 'short' } | null;

export interface HoldToTalkProps {
  onSend: (blob: Blob, durationMs: number, waveform: number[]) => void;
  /** Tiêm để test */
  createRecorder?: () => VoiceRecorder;
  computeWaveform?: (b: Blob) => Promise<number[]>;
}

/**
 * Nút "Giữ để nói": giữ = ghi, thả = gửi, vuốt lên rồi thả = hủy, chạm ngắn < 0,5 giây = bỏ, đủ 120 giây tự gửi.
 * Dùng được KHÔNG cần giữ: Phím cách/Enter bắt đầu, bấm lần nữa để gửi, Esc để hủy (trình đọc màn hình, bàn phím).
 * Rời màn hình khi đang ghi thì hủy và trả micro lại.
 */
export function HoldToTalk({ onSend, createRecorder = createVoiceRecorder, computeWaveform = defaultWaveform }: HoldToTalkProps) {
  const t = useT();
  const [recording, setRecording] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [notice, setNotice] = useState<Notice>(null);
  const [canSettings, setCanSettings] = useState(false);
  const rec = useRef<VoiceRecorder | null>(null);
  const starting = useRef<Promise<boolean> | null>(null);
  const startY = useRef(0);
  const cancelRef = useRef(false);
  const t0 = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      rec.current?.cancel();
      rec.current = null;
    };
  }, []);

  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => setElapsed(Date.now() - t0.current), 250);
    return () => clearInterval(id);
  }, [recording]);

  const reset = useCallback(() => {
    rec.current = null;
    starting.current = null;
    cancelRef.current = false;
    if (!mounted.current) return;
    setRecording(false);
    setCancelling(false);
    setElapsed(0);
  }, []);

  const deliver = useCallback(
    async (res: VoiceResult) => {
      reset();
      if (res.tooShort) return mounted.current ? setNotice({ kind: 'short' }) : undefined;
      if (!res.blob) return;
      const wave = await computeWaveform(res.blob);
      if (mounted.current) onSend(res.blob, res.durationMs, wave);
    },
    [computeWaveform, onSend, reset]
  );

  const begin = useCallback(() => {
    if (rec.current) return;
    setNotice(null);
    const r = createRecorder();
    rec.current = r;
    cancelRef.current = false;
    t0.current = Date.now();
    setElapsed(0);
    setRecording(true);
    starting.current = r.start((res) => void deliver(res)).then(
      () => true,
      (e) => {
        const code = e instanceof RecorderError ? e.code : 'failed';
        reset();
        if (mounted.current) {
          setNotice({ kind: 'error', code });
          if (code === 'denied') void import('@vietlearning/native').then((m) => mounted.current && setCanSettings(m.canOpenAppSettings()), () => undefined);
        }
        return false;
      }
    );
  }, [createRecorder, deliver, reset]);

  /** Kết thúc: gửi (thả tay/bấm lần hai) hoặc hủy */
  const end = useCallback(
    async (send: boolean) => {
      const r = rec.current;
      if (!r) return;
      // Người dùng thả tay trong lúc hộp thoại xin quyền micro còn mở: chờ xin xong rồi mới dừng
      const started = await starting.current;
      if (!started || rec.current !== r) return;
      if (!send) {
        r.cancel();
        return reset();
      }
      await deliver(await r.stop());
    },
    [deliver, reset]
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.repeat) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (rec.current) void end(true);
      else begin();
    } else if (e.key === 'Escape' && rec.current) {
      e.preventDefault();
      void end(false);
    }
  };

  const hint = cancelling ? t('media.releaseToCancel') : t('media.releaseToSend');
  const tick = Math.floor(elapsed / 250);
  return (
    <div className="ht">
      {recording && (
        <div role="status" style={recCardStyle}>
          <div style={recTopStyle}>
            <span style={recLabelStyle}>
              <span aria-hidden="true" style={recDotStyle} />
              <span>{t('media.recordingLabel')}</span>
            </span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(elapsed)}</span>
          </div>
          <div data-waveform aria-hidden="true" style={recWaveStyle}>
            {WAVE_BASE.map((base, i) => {
              const h = cancelling ? 8 : Math.max(8, Math.min(31, WAVE_BASE[(i + tick) % WAVE_BASE.length] ?? base));
              return (
                <i
                  key={i}
                  style={{
                    display: 'block',
                    flex: 1,
                    maxWidth: 4,
                    height: h,
                    borderRadius: 8,
                    background: 'currentColor',
                    opacity: cancelling ? 0.35 : 0.85
                  }}
                />
              );
            })}
          </div>
          <div style={recActionsStyle}>
            <button type="button" style={recCancelBtnStyle} onClick={() => void end(false)}>
              {t('media.cancelRecord')}
            </button>
            <button type="button" style={recSendBtnStyle} onClick={() => void end(true)}>
              {t('chat.send')}
            </button>
          </div>
          <p style={{ margin: '8px 0 0', textAlign: 'center', fontSize: 12, color: 'var(--ct-ink-muted)' }}>{hint}</p>
        </div>
      )}
      <button
        type="button"
        aria-pressed={recording}
        aria-describedby="media-kb-hint"
        style={micBtnStyle(recording, cancelling)}
        className={recording && !cancelling ? 'cta icon-btn' : 'quiet icon-btn'}
        onPointerDown={(e) => {
          if (e.button !== undefined && e.button > 0) return;
          startY.current = e.clientY;
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          begin();
        }}
        onPointerMove={(e) => {
          if (!rec.current) return;
          const c = startY.current - e.clientY > CANCEL_DRAG;
          cancelRef.current = c;
          setCancelling(c);
        }}
        onPointerUp={() => void end(!cancelRef.current)}
        onPointerCancel={() => void end(false)}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={onKeyDown}
        onKeyUp={(e) => e.key === ' ' && e.preventDefault()}
      >
        <MicIcon />
        <span className="sr-only">{t('media.hold')}</span>
      </button>
      <span id="media-kb-hint" className="sr-only">
        {t('media.kbHint')}
      </span>
      {notice?.kind === 'short' && (
        <p role="status" className="m-0 text-center text-sm text-ink-soft">
          {t('media.tooShort')}
        </p>
      )}
      {notice?.kind === 'error' && (
        <div role="alert" className="flex flex-col items-start gap-1 rounded-xl bg-surface-2 px-3 py-2 text-sm font-bold text-ink">
          <span>{notice.code === 'denied' ? t('media.micDenied') : notice.code === 'no_mic' ? t('media.noMic') : notice.code === 'unsupported' ? t('media.noRecord') : t('media.recFailed')}</span>
          {notice.code === 'denied' && canSettings && (
            <button type="button" className="min-h-11 rounded-xl border border-line-strong bg-surface px-3 text-sm font-bold text-ink" onClick={() => void import('@vietlearning/native').then((m) => m.openAppSettings())}>
              {t('media.openSettings')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
