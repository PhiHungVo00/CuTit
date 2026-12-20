import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type Ref } from 'react';
import { canOpenAppSettings, openAppSettings, capturePhoto } from '@vietlearning/native';
import type { Remaining } from '@vietlearning/contracts/api';
import { Button, Icon } from '@vietlearning/ui';
import { useT } from '../i18n';
import { MicIcon, SendIcon } from './icons';
import type { ChatImage } from './useChatSession';
import { MAX_VOICE_MS, useVoiceInput } from './useVoiceInput';

/** Đếm ngược hiện từ giây thứ 10 của tin giọng nói (tối đa 15 giây) */
export const COUNTDOWN_FROM_MS = 10_000;

const round = 'chat-btn';

/**
 * Ô soạn kiểu Messenger: ô chữ, nút chụp ảnh (capturePhoto), nút giữ để nói, gửi.
 * Chữ nghe được đưa vào ô để người học xem/sửa rồi mới gửi (STT có thể nghe nhầm).
 */
export function Composer({ busy, remaining, placeholder, ensureConsent, onSend, onCancel, photoButton, photoStudy }: { busy: boolean; remaining?: Remaining; placeholder: string; ensureConsent: (cap: 'voice' | 'camera') => Promise<boolean>; onSend: (text: string, opts?: { image?: ChatImage; kind?: 'text' | 'voice' | 'image' }) => void; onCancel: () => void; photoButton?: Ref<HTMLButtonElement>; photoStudy?: { label: string; open: () => void } }) {
  const t = useT();
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const fromVoice = useRef(false);
  /** ngón tay còn đang giữ nút micro (hoặc bàn phím đã bật); hộp đồng ý hiện giữa chừng thì phải giữ lại lần nữa */
  const holding = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const voice = useVoiceInput(({ text, mock }) => {
    fromVoice.current = true;
    setDraft((d) => (d.trim() ? `${d.trim()} ${text}` : text).slice(0, 500));
    setNote(mock ? t('voiceMock') : t('voiceCheck'));
    inputRef.current?.focus();
  });
  const recording = voice.status === 'recording';

  // Đếm ngược: bắt đầu hiện từ giây 10; tự dừng ở 15 s thì giải thích vì sao
  const startedAt = useRef(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [hitLimit, setHitLimit] = useState(false);
  useEffect(() => {
    if (!recording) return;
    startedAt.current = Date.now();
    setHitLimit(false);
    const id = window.setInterval(() => {
      const elapsed = Date.now() - startedAt.current;
      setSecondsLeft(elapsed >= COUNTDOWN_FROM_MS ? Math.max(0, Math.ceil((MAX_VOICE_MS - elapsed) / 1000)) : null);
    }, 250);
    return () => {
      window.clearInterval(id);
      setSecondsLeft(null);
      if (Date.now() - startedAt.current >= MAX_VOICE_MS - 500) setHitLimit(true);
    };
  }, [recording]);

  const noSpeech = remaining !== undefined && remaining.sttSeconds === 0;
  const noPhoto = remaining !== undefined && remaining.visionImages === 0;

  const startTalk = async () => {
    if (recording || busy || noSpeech) return;
    if (!(await ensureConsent('voice'))) return;
    if (!holding.current) return;
    setNote('');
    void voice.start();
  };
  const stopTalk = () => {
    holding.current = false;
    if (recording) void voice.stop();
  };
  const onMicKey = (e: KeyboardEvent) => {
    // Bàn phím/đọc màn hình không "giữ" được: Enter/Space bật-tắt
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (recording) stopTalk();
      else {
        holding.current = true;
        void startTalk();
      }
    }
  };

  const takePhoto = async () => {
    if (busy || noPhoto) return;
    if (!(await ensureConsent('camera'))) return;
    setPhotoError(null);
    try {
      const img = await capturePhoto();
      if (!img) return; // người dùng hủy
      onSend(draft.trim() || t('imageDefault'), { image: { base64: img.base64, previewUrl: img.previewUrl }, kind: 'image' });
      setDraft('');
      setNote('');
    } catch (e) {
      const code = (e as { code?: string }).code;
      setPhotoError(code === 'permission-denied' || code === 'no-camera' || code === 'unsupported' ? code : 'failed');
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || busy) return;
    onSend(draft, { kind: fromVoice.current ? 'voice' : 'text' });
    fromVoice.current = false;
    setDraft('');
    setNote('');
  };

  return (
    <div className="chat-bar">
      <form onSubmit={submit}>
        <button type="button" ref={photoButton} className={round} aria-label={t('takePhoto')} title={t('takePhoto')} disabled={busy || noPhoto} onClick={() => void takePhoto()}>
          <Icon name="camera" size={22} />
        </button>
        <label htmlFor="ct-chat-input" className="sr-only">
          {t('messageLabel')}
        </label>
        <input
          ref={inputRef}
          id="ct-chat-input"
          lang="vi"
          value={draft}
          maxLength={500}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={recording ? t('listening') : placeholder}
          autoComplete="off"
          enterKeyHint="send"
        />
        <button
          type="button"
          className={round}
          aria-label={t('holdToTalk')}
          title={t('holdToTalk')}
          aria-pressed={recording}
          disabled={busy || noSpeech}
          onPointerDown={() => {
            holding.current = true;
            void startTalk();
          }}
          onPointerUp={stopTalk}
          onPointerCancel={stopTalk}
          onPointerLeave={stopTalk}
          onKeyDown={onMicKey}
          style={{ touchAction: 'none' }}
        >
          <MicIcon />
        </button>
        {busy ? (
          <Button variant="secondary" onClick={onCancel}>
            {t('stop')}
          </Button>
        ) : (
          <button type="submit" className={`${round} go`} aria-label={t('send')} disabled={!draft.trim()}>
            <SendIcon />
          </button>
        )}
      </form>
      {photoStudy && <button type="button" className="chat-photo-study" onClick={photoStudy.open}>{photoStudy.label}</button>}
      {recording && (
        <p role="status" className="warn">
          {secondsLeft !== null ? t('recordingCountdown', { n: secondsLeft }) : t('listening')}
        </p>
      )}
      {voice.status === 'transcribing' && (
        <p role="status">
          {t('transcribing')}
        </p>
      )}
      {hitLimit && !recording && <p>{t('voiceLimitReached')}</p>}
      {note && !voice.error && voice.status === 'idle' && <p>{note}</p>}
      {noSpeech && <p>{t('noSpeechLeft')}</p>}
      {noPhoto && <p>{t('noPhotoLeft')}</p>}
      {photoError && (
        <div role="alert" className="chat-note">
          <p>{t(`camera.${photoError}` as 'camera.failed')}</p>
          {photoError === 'permission-denied' && canOpenAppSettings() && (
            <Button variant="secondary" onClick={() => void openAppSettings()}>
              {t('openSettings')}
            </Button>
          )}
        </div>
      )}
      {voice.error && (
        <div role="alert" className="chat-note">
          <p>{t(`voice.${voice.error}`)}</p>
          {voice.error === 'permission-denied' && canOpenAppSettings() && (
            <Button variant="secondary" onClick={() => void openAppSettings()}>
              {t('openSettings')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
