import { useCT } from './i18n';

const round = 'inline-flex size-14 items-center justify-center rounded-full border border-line-strong font-bold text-ink';

/** Nút điều khiển cuộc gọi: mọi nút đủ nhãn chữ cho trình đọc màn hình (không chỉ biểu tượng). */
export function CallControls({
  muted,
  camAvailable,
  camOn,
  onMute,
  onCam,
  onHangup,
  speakerOn,
  onSpeaker
}: {
  muted: boolean;
  camAvailable: boolean;
  camOn: boolean;
  onMute: () => void;
  onCam: () => void;
  onHangup: () => void;
  speakerOn?: boolean;
  /** Chỉ app native đổi được loa */
  onSpeaker?: () => void;
}) {
  const t = useCT();
  return (
    <div role="group" aria-label={t('call.controls')} className="flex items-center justify-center gap-4 pb-[calc(16px+env(safe-area-inset-bottom))] pt-3">
      <button type="button" aria-pressed={muted} aria-label={muted ? t('call.unmute') : t('call.mute')} className={round + (muted ? ' bg-accent text-accent-ink' : ' bg-surface')} onClick={onMute}>
        <span aria-hidden="true">{muted ? '🔇' : '🎤'}</span>
      </button>
      {camAvailable && (
        <button type="button" aria-pressed={camOn} aria-label={camOn ? t('call.camOff') : t('call.camOn')} className={round + (camOn ? ' bg-surface' : ' bg-accent text-accent-ink')} onClick={onCam}>
          <span aria-hidden="true">{camOn ? '📷' : '🚫'}</span>
        </button>
      )}
      {onSpeaker && (
        <button type="button" aria-pressed={speakerOn} aria-label={t('call.speaker')} className={round + (speakerOn ? ' bg-accent text-accent-ink' : ' bg-surface')} onClick={onSpeaker}>
          <span aria-hidden="true">🔊</span>
        </button>
      )}
      <button type="button" aria-label={t('call.hangup')} className={round + ' bg-danger text-danger-ink'} onClick={onHangup}>
        <span aria-hidden="true">📞</span>
      </button>
    </div>
  );
}
