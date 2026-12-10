/**
 * Bong bóng tin nhắn kiểu Messenger (người học bên phải, Cu Tít bên trái, tin chưa gửi được có nút gửi lại).
 * Mẫu bố cục tham khảo ý tưởng của @chatscope/chat-ui-kit-react (MIT) — chỉ học cách chia nhóm, KHÔNG chép mã.
 */
import { memo } from 'react';
import { Button, Icon } from '@vietlearning/ui';
import { CU_CAST } from '@vietlearning/ui/cu';
import { SlowListen, say as sayAt } from '../listen';
import { AgentBlockView } from './AgentBlockView';
import type { ChatMessage } from './useChatSession';
import { useT } from '../i18n';

const BASE = 0.95;

export const MessageBubble = memo(function MessageBubble({ message: m, tutorName, avatar, onResend }: { message: ChatMessage; tutorName: string; avatar: boolean; onResend: (id: string) => void }) {
  const t = useT();
  if (m.role === 'user') {
    const failed = m.status === 'failed';
    return (
      <div className="chat-me" data-status={failed ? 'failed' : 'sent'}>
        {m.image && <img src={m.image.previewUrl} alt={t('imageSent')} className="max-h-48 max-w-full self-end rounded-2xl rounded-br-md border border-line object-cover" />}
        <p lang="vi" className="chat-bub">
          {m.text}
        </p>
        {failed && (
          <div role="alert" className="flex flex-wrap items-center justify-end gap-2 text-sm text-danger-ink">
            <span>
              <strong>{t('notSent')}</strong>
              {m.errorText ? ` · ${m.errorText}` : ''}
            </span>
            {m.canRetry && (
              <Button variant="secondary" onClick={() => onResend(m.id)}>
                {t('resend')}
              </Button>
            )}
          </div>
        )}
        {m.correction && (
          <div className="rounded-xl border border-line bg-surface px-3 py-2 text-sm">
            <p className="m-0 text-ink">
              {t('shouldWrite')} <strong lang="vi">{m.correction.corrected}</strong>
            </p>
            <p className="m-0 text-ink-muted">{m.correction.explanation}</p>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="chat-row">
      {avatar && <img className="cast" src={CU_CAST.wave} alt="" width={40} height={44} />}
      <div className="col">
        <div className="chat-bub">
          <small>
            {tutorName}
            {m.mock && t('mockLabel')}
          </small>
          <span lang="vi">{m.text || (m.pending ? '…' : '')}</span>
        </div>
        {!m.pending && m.text && (
          <div className="flex gap-2 self-start">
            <Button variant="secondary" onClick={() => void sayAt(m.text, BASE)}>
              <Icon name="loa" size={18} />
              {t('listen')}
            </Button>
            <SlowListen text={m.text} base={BASE} className="min-h-11 min-w-11 rounded-xl border border-line bg-surface-2 px-3 text-base" />
          </div>
        )}
        {m.blocks?.map((b) => <AgentBlockView key={b.id} block={b} />)}
      </div>
    </div>
  );
});
