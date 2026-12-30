import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MutableRefObject } from 'react';
import { Link } from 'react-router-dom';
import { canOpenAppSettings, openAppSettings, capturePhoto } from '@vietlearning/native';
import type { Remaining } from '@vietlearning/contracts/api';
import { Button, Icon } from '@vietlearning/ui';
import { useT } from '../i18n';
import { MicIcon, PlusIcon, SendIcon } from './icons';
import type { ChatImage } from './useChatSession';
import { MAX_VOICE_MS, useVoiceInput } from './useVoiceInput';

/** Đếm ngược hiện từ giây thứ 10 của tin giọng nói (tối đa 15 giây) */
export const COUNTDOWN_FROM_MS = 10_000;

export interface ComposerProps {
  busy: boolean;
  remaining?: Remaining;
  placeholder: string;
  ensureConsent: (cap: 'voice' | 'camera') => Promise<boolean>;
  onSend: (text: string, opts?: { image?: ChatImage; kind?: 'text' | 'voice' | 'image' }) => void;
  onCancel: () => void;
  /** Nhãn nhóm menu "+" (Lối tắt trò chuyện / Chat shortcuts) */
  menuLabel?: string;
  /** Công cụ học từ trong ảnh (CameraStudyTool) */
  photoStudy?: { label: string; open: () => void };
  /** Đường dẫn màn nhập vai */
  roleplayTo?: string;
  /** Bật/tắt góc kể chuyện mẫu khi chưa có tin nhắn */
  sampleToggle?: { expanded: boolean; label: string; toggle: () => void };
  /** Cho phép lối tắt đầu màn mở chụp ảnh dùng chung luồng hỏi đồng ý camera */
  photoRef?: MutableRefObject<(() => void) | null>;
}

/**
 * Ô soạn kiểu app nhắn tin: menu "+" gom tiện ích phụ (chụp ảnh, học từ trong ảnh, nhập vai, mẫu),
 * ô chữ, nút giữ để nói, nút gửi. Chữ nghe được đưa vào ô để người học xem/sửa rồi mới gửi.
 */
export function Composer({ busy, remaining, placeholder, ensureConsent, onSend, onCancel, menuLabel, photoStudy, roleplayTo, sampleToggle, photoRef }: ComposerProps) {
  const t = useT();
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const fromVoice = useRef(false);
  /** ngón tay còn đang giữ nút micro (hoặc bàn phím đã bật); hộp đồng ý hiện giữa chừng thì phải giữ lại lần nữa */
  const holding = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const voice = useVoiceInput(({ text }) => {
    fromVoice.current = true;
    setDraft((d) => (d.trim() ? `${d.trim()} ${text}` : text).slice(0, 500));
    setNote(t('voiceCheck'));
    inputRef.current?.focus();
  });
  const recording = voice.status === 'recording';

  // Đóng menu "+" khi bấm ra ngoài hoặc nhấn Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenuOpen(false);
        moreRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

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
    setMenuOpen(false);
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
    setMenuOpen(false);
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

  useEffect(() => {
    if (!photoRef) return;
    photoRef.current = () => void takePhoto();
    return () => {
      photoRef.current = null;
    };
  });

  const openPhotoStudy = () => {
    setMenuOpen(false);
    // Trả focus về nút "+" trước khi mở dialog để đóng dialog không rơi focus.
    moreRef.current?.focus();
    photoStudy?.open();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || busy) return;
    setMenuOpen(false);
    onSend(draft, { kind: fromVoice.current ? 'voice' : 'text' });
    fromVoice.current = false;
    setDraft('');
    setNote('');
  };

  return (
    <div ref={barRef} className="chat-bar">
      {recording && (
        <p role="status" className="warn">
          {secondsLeft !== null ? t('recordingCountdown', { n: secondsLeft }) : t('listening')}
        </p>
      )}
      {voice.status === 'transcribing' && <p role="status">{t('transcribing')}</p>}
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
      {menuOpen && (
        <div id="chat-more-menu" className="chat-menu" role="group" aria-label={menuLabel ?? t('moreActions')}>
          <button type="button" className="chat-menu-item" disabled={busy || noPhoto} onClick={() => void takePhoto()}>
            <Icon name="camera" size={20} />
            <span>{t('takePhoto')}</span>
          </button>
          {photoStudy && (
            <button type="button" className="chat-menu-item" onClick={openPhotoStudy}>
              <Icon name="hoc" size={20} />
              <span>{photoStudy.label}</span>
            </button>
          )}
          {roleplayTo && (
            <Link to={roleplayTo} className="chat-menu-item" onClick={() => setMenuOpen(false)}>
              <Icon name="nhap-vai" size={20} />
              <span>{t('roleplayLink')}</span>
            </Link>
          )}
          {sampleToggle && (
            <button
              type="button"
              className="chat-menu-item"
              aria-pressed={sampleToggle.expanded}
              onClick={() => {
                sampleToggle.toggle();
                setMenuOpen(false);
              }}
            >
              <Icon name="chat" size={20} />
              <span>{sampleToggle.label}</span>
            </button>
          )}
        </div>
      )}
      <form onSubmit={submit}>
        <button
          ref={moreRef}
          type="button"
          className="chat-btn plus"
          aria-label={t('moreActions')}
          title={t('moreActions')}
          aria-expanded={menuOpen}
          aria-controls="chat-more-menu"
          onClick={() => setMenuOpen((v) => !v)}
        >
          <PlusIcon />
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
          className="chat-btn"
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
          <button type="submit" className="chat-btn go" aria-label={t('send')} disabled={!draft.trim()}>
            <SendIcon />
          </button>
        )}
      </form>
    </div>
  );
}
