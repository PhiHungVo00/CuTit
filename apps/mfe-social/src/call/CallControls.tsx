import { Ctl } from './CallStage';
import { useCT } from './i18n';

/** Nút điều khiển cuộc gọi (lưới nút tròn kiểu iOS): mọi nút đủ nhãn chữ cho trình đọc màn hình (không chỉ biểu tượng). */
export function CallControls({
  muted,
  camAvailable,
  camOn,
  onMute,
  onCam,
  onHangup,
  speakerOn,
  onSpeaker,
  onVideo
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
  /** Cuộc gọi thoại: chuyển sang gọi video (gọi lại bằng video trong cùng cuộc trò chuyện) */
  onVideo?: () => void;
}) {
  const t = useCT();
  return (
    <div role="group" aria-label={t('call.controls')} className="stage-bar">
      <Ctl caption={muted ? t('call.unmute') : t('call.mute')}>
        <button type="button" aria-pressed={muted} aria-label={muted ? t('call.unmute') : t('call.mute')} className={muted ? 'on' : ''} onClick={onMute}>
          <span aria-hidden="true">{muted ? '🔇' : '🎤'}</span>
        </button>
      </Ctl>
      {onSpeaker && (
        <Ctl caption={t('call.speaker')}>
          <button type="button" aria-pressed={speakerOn} aria-label={t('call.speaker')} className={speakerOn ? 'on' : ''} onClick={onSpeaker}>
            <span aria-hidden="true">🔊</span>
          </button>
        </Ctl>
      )}
      {camAvailable ? (
        <Ctl caption={camOn ? t('call.camOff') : t('call.camOn')}>
          <button type="button" aria-pressed={camOn} aria-label={camOn ? t('call.camOff') : t('call.camOn')} className={camOn ? '' : 'on'} onClick={onCam}>
            <span aria-hidden="true">{camOn ? '📷' : '🚫'}</span>
          </button>
        </Ctl>
      ) : (
        onVideo && (
          <Ctl caption={t('call.toVideo')}>
            <button type="button" aria-label={t('call.toVideo')} onClick={onVideo}>
              <span aria-hidden="true">📹</span>
            </button>
          </Ctl>
        )
      )}
      <Ctl caption={t('call.endShort')}>
        <button type="button" aria-label={t('call.hangup')} className="no" onClick={onHangup}>
          <span aria-hidden="true">✕</span>
        </button>
      </Ctl>
    </div>
  );
}
