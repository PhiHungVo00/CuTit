import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, CuTit, Icon } from '@vietlearning/ui';
import type { NewWord } from '@vietlearning/contracts/api';
import type { ChatMessage } from '../chat/useChatSession';
import { t as tConv, useT } from '../i18n';
import { buildSummary } from '../summary/summaryItems';
import { SessionSummary } from '../summary/SessionSummary';
import { useT as useCallT } from './i18n';
import type { CameraOffReason } from './callMachine';
import { VideoCallView } from './VideoCallView';

export function CallStage({ mood, status, camera, level, children }: {
  mood: 'noi' | 'suy-nghi' | 'nghe' | 'chao';
  status: string;
  camera: {
    onVideo?: (video: HTMLVideoElement | null) => void;
    onOff: (reason: CameraOffReason) => void;
    note: CameraOffReason | null;
  };
  level?: number;
  children: ReactNode;
}) {
  const tc = useCallT();
  return (
    <section className="flex flex-col items-center gap-2 rounded-2xl border border-line-strong bg-surface p-4 text-center shadow-card">
      <CuTit mood={mood} size={112} />
      <p role="status" aria-live="polite" className="m-0 text-[16px] font-bold text-ink" data-testid="call-status">{status}</p>
      {camera.onVideo && <VideoCallView onVideo={camera.onVideo} onCameraOff={camera.onOff} />}
      {camera.note && (
        <p role="status" className="m-0 w-full rounded-xl bg-surface-2 p-3 text-sm text-ink" data-testid="camera-note">
          {tc(camera.note === 'permission-denied' ? 'cameraDenied' : camera.note === 'user' ? 'cameraStopped' : 'cameraFailed')}
        </p>
      )}
      {level !== undefined && (
        <div aria-hidden="true" className="h-2 w-40 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full origin-left rounded-full bg-accent" style={{ transform: `scaleX(${Math.max(0.05, level)})` }} />
        </div>
      )}
      {children}
    </section>
  );
}

export function CallComposer({ draft, onDraft, onSend, disabled }: {
  draft: string; onDraft: (text: string) => void; onSend: (text: string) => void; disabled?: boolean;
}) {
  const t = useT();
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      const text = draft.trim().slice(0, 500);
      if (text && !disabled) onSend(text);
    }} className="flex gap-2 rounded-2xl border border-line-strong bg-surface p-2 shadow-card">
      <label htmlFor="ct-call-input" className="sr-only">{t('messageLabel')}</label>
      <input
        id="ct-call-input"
        lang="vi"
        value={draft}
        maxLength={500}
        onChange={(e) => onDraft(e.target.value)}
        placeholder={t('chatPlaceholder')}
        autoComplete="off"
        enterKeyHint="send"
        className="min-h-12 min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-3 text-[16px] text-ink"
      />
      <Button type="submit" disabled={disabled || !draft.trim()}>{t('send')}</Button>
    </form>
  );
}

export function CallControls({ subtitles, onSubtitles, typing, onInput, onHangup, inputDisabled, children }: {
  subtitles: boolean; onSubtitles: () => void; typing: boolean; onInput: () => void;
  onHangup: () => void; inputDisabled?: boolean; children?: ReactNode;
}) {
  const t = useT();
  return (
    <div className="grid grid-cols-2 gap-2">
      {children}
      <Button variant="secondary" aria-pressed={subtitles} onClick={onSubtitles}>
        {subtitles ? t('subtitlesOn') : t('subtitlesOff')}
      </Button>
      <Button variant="secondary" onClick={onInput} disabled={inputDisabled}>{typing ? t('speakInstead') : t('typeInstead')}</Button>
      <Button variant="danger" onClick={onHangup} style={children ? undefined : { gridColumn: '1/-1' }}>
        <Icon name="goi" size={18} />
        {t('hangUp')}
      </Button>
    </div>
  );
}

export function CallCaptions({ messages, visible }: { messages: readonly ChatMessage[]; visible: boolean }) {
  const t = useT();
  if (!visible) return <p className="m-0 text-center text-sm text-ink-muted">{t('subtitlesHidden')}</p>;
  return (
    <div role="log" aria-label={t('subtitles')} className="flex flex-col gap-2">
      {messages.filter((m) => m.text).map((m) => (
        <div key={m.id} className={`flex max-w-[90%] flex-col gap-1 ${m.role === 'user' ? 'self-end' : 'self-start'}`}>
          <p className="m-0 text-xs font-bold text-ink-muted">
            {m.role === 'user' ? t('you') : 'Bé Cu Tít'}
            {m.mock && t('mockLabel')}
          </p>
          <p lang="vi" className={`m-0 rounded-2xl px-3 py-2 text-[16px] ${m.role === 'user' ? 'bg-accent text-accent-ink' : 'border border-line-strong bg-surface text-ink'}`}>
            {m.text}
          </p>
          {m.correction && (
            <p className="m-0 rounded-xl border border-line bg-surface px-3 py-1 text-sm text-ink">
              {t('shouldSay')} <strong lang="vi">{m.correction.corrected}</strong>
            </p>
          )}
        </div>
      ))}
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
