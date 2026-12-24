import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, CuTit, Icon } from '@vietlearning/ui';
import '@vietlearning/ui/cu-live.css';
import type { NewWord } from '@vietlearning/contracts/api';
import type { ChatMessage } from '../chat/useChatSession';
import { t as tConv, useT } from '../i18n';
import { buildSummary } from '../summary/summaryItems';
import { SessionSummary } from '../summary/SessionSummary';
import { CallIcon } from './CallIcon';
import { useT as useCallT } from './i18n';
import type { CameraOffReason } from './callMachine';
import { VideoCallView } from './VideoCallView';

/** Khung của màn trước và sau cuộc gọi. Trong cuộc gọi, `CallView` phủ kín màn. */
export function CallPage({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <div className="mx-auto flex max-w-[560px] flex-col gap-4">
      <header className="flex items-center justify-between gap-2 border-b-2 border-line pb-4">
        <h1 className="m-0 text-[26px] font-black leading-tight tracking-tight text-heading">{t('callTitle')}</h1>
        <Link to="/hoi-thoai" className="flex min-h-11 items-center gap-1 rounded-xl border border-line-strong bg-surface px-3 text-sm font-bold text-ink no-underline">
          <Icon name="chat" size={18} />
          {t('chatLink')}
        </Link>
      </header>
      {children}
    </div>
  );
}

/**
 * Màn đang gọi, dùng chung cho gọi trực tiếp và gọi theo lượt. Bố cục theo Gemini Live (chủ dự án duyệt 24/12/2026):
 * Cu Tít ở giữa, câu mới nhất chữ lớn, một thanh dưới cùng gồm camera, ô gõ, micro và gác máy.
 */
export function CallView({ mood, status, time, level = 0, messages, subtitles, onSubtitles, camera, mic, typing, onTyping, onSend, sendDisabled, onHangup, menu, children }: {
  mood: 'noi' | 'suy-nghi' | 'nghe' | 'chao';
  status: string;
  /** Thời gian hoặc số lượt còn lại, ở thanh trên */
  time?: ReactNode;
  /** Độ lớn giọng nói 0..1 */
  level?: number;
  messages: readonly ChatMessage[];
  subtitles: boolean;
  onSubtitles: () => void;
  camera: {
    /** Có hàm này = đang mở camera */
    onVideo?: (video: HTMLVideoElement | null) => void;
    onOff: (reason: CameraOffReason) => void;
    onOn: () => void;
    /** Bấm camera sẽ sang cuộc gọi video khác, không phải bật ngay */
    switches: boolean;
    disabled?: boolean;
    note: CameraOffReason | null;
  };
  mic: { on: boolean; onToggle: () => void; disabled?: boolean };
  typing: boolean;
  onTyping: (typing: boolean) => void;
  /** Trả về false nếu chưa gửi được: giữ lại chữ đang gõ */
  onSend: (text: string) => boolean | void;
  sendDisabled?: boolean;
  onHangup: () => void;
  menu?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  const tc = useCallT();
  const [menuOpen, setMenuOpen] = useState(false);
  const [transcript, setTranscript] = useState(false);
  const [draft, setDraft] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const focusInput = useRef(false);
  const log = useRef<HTMLDivElement>(null);
  const said = messages.filter((m) => m.text);
  const last = said[said.length - 1];
  const tutor = said.filter((m) => m.role !== 'user').pop();
  const learner = said.filter((m) => m.role === 'user').pop();
  const showLog = subtitles && transcript;
  const video = !!camera.onVideo;

  useEffect(() => {
    if (typing && focusInput.current) input.current?.focus();
    focusInput.current = false;
  }, [typing]);
  useEffect(() => {
    if (showLog && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [showLog, last?.text]);

  const cameraLabel = tc(video ? 'cameraOff' : camera.switches ? 'toVideo' : 'cameraOn');
  const cameraButton = (
    <button type="button" className={`cl-ib${video ? ' on' : ''}`} aria-label={cameraLabel} title={cameraLabel} disabled={camera.disabled}
      onClick={() => (video ? camera.onOff('user') : camera.onOn())}>
      <CallIcon name="video" />
    </button>
  );
  const micLabel = tc(mic.on ? 'micMute' : 'micUnmute');
  const controls = (
    <>
      <button type="button" className={`cl-ib${mic.on ? '' : ' off'}`} aria-label={micLabel} title={micLabel} disabled={mic.disabled} onClick={mic.onToggle}>
        <CallIcon name={mic.on ? 'micro' : 'tatMicro'} />
      </button>
      {typing && (
        <button type="submit" className="cl-ib on" aria-label={t('send')} title={t('send')} disabled={sendDisabled || !draft.trim()}>
          <CallIcon name="gui" />
        </button>
      )}
      <button type="button" className="cl-ib end" aria-label={t('hangUp')} title={t('hangUp')} onClick={onHangup}>
        <CallIcon name="dong" />
      </button>
    </>
  );

  return (
    <div className={`cl is-${mood}${typing ? ' is-typing' : ''}${video ? ' is-video' : ''}${mic.on ? '' : ' is-off'}`}
      style={{ '--l': level.toFixed(2) } as CSSProperties}
      onKeyDown={(e) => { if (e.key === 'Escape') setMenuOpen(false); }}>
      {camera.onVideo && <VideoCallView onVideo={camera.onVideo} onCameraOff={camera.onOff} />}
      <div className="cl-col">
        <header className="cl-top">
          <Link to="/hoi-thoai" className="cl-ib" aria-label={tc('backToChat')}><CallIcon name="quayLai" /></Link>
          <h1>Cu Tít</h1>
          {time}
          <button type="button" className="cl-ib" aria-pressed={subtitles} aria-label={t('subtitles')} title={t('subtitles')} onClick={onSubtitles}>
            <CallIcon name="phuDe" />
          </button>
          <button type="button" className="cl-ib" aria-expanded={menuOpen} aria-label={tc('more')} title={tc('more')} onClick={() => setMenuOpen((open) => !open)}>
            <CallIcon name="them" />
          </button>
          {menuOpen && (
            <div className="cl-menu" onClick={(e) => { if ((e.target as Element).closest('button')) setMenuOpen(false); }}>
              <button type="button" onClick={() => {
                setTranscript(!showLog);
                if (!subtitles) onSubtitles();
              }}>
                {tc(showLog ? 'transcriptHide' : 'transcript')}
              </button>
              {menu}
            </div>
          )}
        </header>
        {menuOpen && <div className="cl-veil" aria-hidden="true" onClick={() => setMenuOpen(false)} />}

        <div className="cl-mid" style={showLog ? { flex: 'none', maxHeight: '45%' } : undefined}>
          {!showLog && <div className="cl-face"><CuTit mood={mood} size={196} /></div>}
          <p role="status" aria-live="polite" className="cl-status" data-testid="call-status">{status}</p>
          {!showLog && (subtitles
            ? tutor && <p aria-hidden="true" lang="vi" className={`cl-say${tutor.text.length > 90 ? ' long' : ''}${tutor === last ? '' : ' old'}`}>{tutor.text}</p>
            : <p className="cl-say long">{t('subtitlesHidden')}</p>)}
          {camera.note && (
            <p role="status" className="cl-note" data-testid="camera-note">
              {tc(camera.note === 'permission-denied' ? 'cameraDenied' : camera.note === 'user' ? 'cameraStopped' : 'cameraFailed')}
            </p>
          )}
          {children}
        </div>

        {subtitles && (
          <div ref={log} role="log" aria-label={t('subtitles')} className={showLog ? 'cl-log' : 'sr-only'}>
            {said.length === 0 && showLog && <p>{tc('noTranscript')}</p>}
            {said.map((m) => <Line key={m.id} message={m} />)}
          </div>
        )}
        {subtitles && !showLog && learner && !(video && learner !== last && !learner.correction) && (
          <div aria-hidden="true" className={`cl-you${learner === last || learner.correction ? '' : ' old'}`}><Line message={learner} /></div>
        )}

        <form className="cl-pill"
          onBlur={(e) => {
            // Bấm ra ngoài khi chưa gõ gì thì thu ô gõ lại; bấm nút trong thanh thì giữ.
            if (typing && !draft && !e.currentTarget.contains(e.relatedTarget)) onTyping(false);
          }}
          onSubmit={(e) => {
            e.preventDefault();
            const text = draft.trim().slice(0, 500);
            if (text && !sendDisabled && onSend(text) !== false) setDraft('');
          }}>
          <div className="cl-wave" aria-hidden="true"><i /><i /><i /></div>
          {typing && (
            <>
              <label htmlFor="ct-call-input" className="sr-only">{t('messageLabel')}</label>
              <input ref={input} id="ct-call-input" lang="vi" value={draft} maxLength={500} onChange={(e) => setDraft(e.target.value)}
                placeholder={t('chatPlaceholder')} autoComplete="off" enterKeyHint="send" className="cl-input" />
            </>
          )}
          <div className="cl-row">
            {cameraButton}
            {typing ? <span className="cl-gap" /> : (
              <button type="button" className="cl-type" disabled={sendDisabled} onClick={() => {
                focusInput.current = true;
                onTyping(true);
              }}>
                {tc('typeToCuTit')}
              </button>
            )}
            {controls}
          </div>
        </form>
      </div>
    </div>
  );
}

function Line({ message: m }: { message: ChatMessage }) {
  const t = useT();
  return (
    <div className={m.role === 'user' ? 'me' : undefined}>
      <small>
        {m.role === 'user' ? t('you') : 'Bé Cu Tít'}
        {m.mock && t('mockLabel')}
      </small>
      <p lang="vi">{m.text}</p>
      {m.correction && (
        <p>{t('shouldSay')} <strong lang="vi">{m.correction.corrected}</strong></p>
      )}
    </div>
  );
}

/** Lời thoại giữ lại từ cuộc gọi trực tiếp khi đang chờ người học đồng ý gọi cách cũ. */
export function CallCaptions({ messages }: { messages: readonly ChatMessage[] }) {
  const t = useT();
  return (
    <div role="log" aria-label={t('subtitles')} className="cl-log">
      {messages.filter((m) => m.text).map((m) => <Line key={m.id} message={m} />)}
    </div>
  );
}

export function CallSummary({ turns, messages = [], words = [], onAgain, quota, note, wordsNotice }: {
  turns: number; messages?: readonly ChatMessage[]; words?: NewWord[]; onAgain: () => void;
  quota?: string | null; note?: string; wordsNotice?: ReactNode;
}) {
  const t = useT();
  const corrections = messages.flatMap((m) => (m.correction ? [m.correction] : []));
  const items = buildSummary(corrections, words, (s) => tConv('youSaid', { text: s }));
  return (
    <section role={wordsNotice === undefined ? 'status' : undefined} aria-labelledby="ct-call-sum" className="flex flex-col gap-3 rounded-2xl border border-line-strong bg-surface p-4 shadow-card">
      <h2 id="ct-call-sum" className="m-0 text-xl font-black text-ink">{t('callSummary', { n: turns })}</h2>
      {quota !== undefined && (
        <div role="alert" className="flex flex-col gap-1 rounded-xl bg-danger-soft p-3 text-danger-ink">
          <p className="m-0 text-[15px] font-bold">{quota}</p>
          <p className="m-0 text-sm">{t('quotaStillFree')}</p>
        </div>
      )}
      {note && <p className="m-0 text-sm text-ink-soft">{note}</p>}
      {wordsNotice}
      {(wordsNotice === undefined || items.length > 0) && <SessionSummary items={items} />}
      {quota === undefined && (
        <Button className="w-full" onClick={onAgain}>
          <Icon name="goi" size={20} />
          {t('callAgain')}
        </Button>
      )}
      <Link to="/" className="min-h-12 rounded-xl border border-line-strong bg-surface-2 px-3 text-sm font-bold text-ink flex items-center justify-center no-underline">
        {t('backHome')}
      </Link>
    </section>
  );
}
