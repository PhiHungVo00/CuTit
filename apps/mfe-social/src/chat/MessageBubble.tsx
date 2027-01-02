import { useUiLanguage } from '@vietlearning/state';
import type { Message, QueuedChatMessage } from '../client/types';
import { Suspense, lazy, type CSSProperties } from 'react';
import { useT } from '../i18n';
import { AttachmentView } from '../media/AttachmentView';

const SystemLine = lazy(() => import('../groups/extras').then((m) => ({ default: m.SystemLine })));

const time = (iso: string, lang: 'vi' | 'en') => new Date(iso).toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
const chip = 'min-h-11 rounded-xl px-2 text-sm font-bold text-accent-text';

const bubbleColors = (mine: boolean): CSSProperties => ({
  background: mine ? 'var(--zone-trail)' : 'var(--zone-friends)',
  borderRadius: mine ? '16px 16px 5px 16px' : '16px 16px 16px 5px',
  border: 0,
  margin: 0,
  color: 'var(--ct-ink)'
});
const textBubbleStyle = (mine: boolean): CSSProperties => ({
  ...bubbleColors(mine),
  padding: '9px 13px',
  fontSize: 15,
  lineHeight: 1.45,
  overflowWrap: 'anywhere',
  maxWidth: '100%'
});
const mediaBubbleStyle = (mine: boolean, kind: Message['kind']): CSSProperties => ({
  ...bubbleColors(mine),
  padding: kind === 'voice' ? '5px 11px 5px 6px' : 5,
  overflow: 'hidden'
});
const metaStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  color: 'var(--ct-ink-muted)',
  fontSize: 12,
  padding: '0 4px'
};

/** Một tin của máy chủ: thường / đã thu hồi / của người đã chặn / có tệp. Tin của mình có Thu hồi, tin vừa thu hồi có Hoàn tác. */
export function MessageBubble({ m, names, onRecall, onRestore, getAttachmentUrl }: { m: Message; names?: ReadonlyMap<string, string>; onRecall?: (id: string) => void; onRestore?: (id: string) => void; getAttachmentUrl?: (id: string) => Promise<{ url: string; expiresAt: string }> }) {
  const t = useT();
  const lang = useUiLanguage();
  if (m.kind === 'system' && m.system)
    return (
      <Suspense fallback={null}>
        <SystemLine ev={m.system} names={names ?? new Map()} />
      </Suspense>
    );
  if (m.blocked)
    return (
      <li className="self-start rounded-2xl border border-dashed border-line-strong px-3 py-2 text-sm italic text-ink-muted">{t('chat.blockedMsg')}</li>
    );
  if (m.deleted)
    return (
      <li className={['flex flex-col gap-1 rounded-2xl border border-dashed border-line-strong px-3 py-2 text-sm text-ink-muted', m.mine ? 'self-end' : 'self-start'].join(' ')}>
        <span className="italic">{t(m.moderated ? 'chat.moderated' : m.mine ? 'chat.recalledMine' : 'chat.recalledTheirs')}</span>
        {m.mine && !m.moderated && onRestore && (
          <button type="button" className={chip + ' self-start'} onClick={() => onRestore(m.id)}>
            {t('chat.restore')}
          </button>
        )}
      </li>
    );
  const label = m.kind === 'image' ? t('list.image') : m.kind === 'voice' ? t('list.voice') : (m.body ?? t('chat.attachment'));
  return (
    <li
      data-side={m.mine ? 'mine' : 'peer'}
      style={{ maxWidth: '86%', alignSelf: m.mine ? 'flex-end' : 'flex-start', alignItems: m.mine ? 'flex-end' : 'flex-start' }}
      className="flex flex-col gap-1"
    >
      {!m.mine && m.sender && <span className="caption px-1">{m.sender.displayName}</span>}
      {m.attachment && getAttachmentUrl ? (
        <div data-bubble={m.mine ? 'mine' : 'peer'} className={['bubble media', m.mine ? 'mine' : ''].join(' ')} style={mediaBubbleStyle(!!m.mine, m.kind)}>
          <AttachmentView attachment={m.attachment} getAttachmentUrl={getAttachmentUrl} />
        </div>
      ) : (
        <p data-bubble={m.mine ? 'mine' : 'peer'} className={['whitespace-pre-wrap break-words', m.mine ? 'mine' : 'bubble'].join(' ')} style={textBubbleStyle(!!m.mine)}>{label}</p>
      )}
      <span style={metaStyle}>
        <time dateTime={m.createdAt}>{time(m.createdAt, lang)}</time>
        {m.mine && onRecall && (
          <button type="button" className={chip} onClick={() => onRecall(m.id)}>
            {t('chat.recall')}
          </button>
        )}
      </span>
    </li>
  );
}

/** Tin chờ gửi / lỗi gửi (chỉ ở máy này): "Đang gửi…" hoặc "Không gửi được" + Gửi lại / Bỏ. */
export function PendingBubble({ p, onResend, onDiscard }: { p: QueuedChatMessage; onResend: (id: string) => void; onDiscard: (id: string) => void }) {
  const t = useT();
  const why = p.error === 'chat_rate'
    ? t('chat.rate')
    : p.error === 'not_a_member'
      ? t('chat.notMember')
      : p.error === 'blocked' || p.error === 'peer_unavailable'
        ? t('chat.blockedSend')
        : p.error === 'storage_full'
          ? t('media.storageFull')
          : p.error === 'attachment_invalid' || p.error === 'file_too_large'
            ? t('media.badFile')
            : p.error === 'outbox_full'
              ? t('chat.outboxFull')
              : t('chat.cannotSend');
  return (
    <li data-side="mine" style={{ maxWidth: '86%', alignSelf: 'flex-end', alignItems: 'flex-end' }} className="flex flex-col gap-1">
      <p data-bubble="mine" className="mine whitespace-pre-wrap break-words" style={textBubbleStyle(true)}>{p.kind === 'image' ? t('list.image') : p.kind === 'voice' ? t('list.voice') : p.body}</p>
      {p.status === 'pending' ? (
        <span role="status" className="px-1 text-sm text-ink-muted">
          {p.error === 'chat_rate' ? why : t('chat.sending')}
        </span>
      ) : (
        <span role="alert" className="flex flex-wrap items-center justify-end gap-2 px-1 text-sm font-bold text-ink">
          <span>{t('chat.failed')}. {why}</span>
          <button type="button" className={chip} onClick={() => onResend(p.clientMsgId)}>
            {t('chat.resend')}
          </button>
          <button type="button" className={chip + ' text-ink-soft'} onClick={() => onDiscard(p.clientMsgId)}>
            {t('chat.discard')}
          </button>
        </span>
      )}
      {p.unsaved && <span role="alert" className="px-1 text-sm font-bold text-ink">{t('chat.unsaved')}</span>}
    </li>
  );
}
