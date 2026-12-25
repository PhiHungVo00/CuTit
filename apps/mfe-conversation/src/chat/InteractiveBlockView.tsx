/**
 * Thẻ bấm được trong chat (đề bài 5.3): gợi ý trả lời và trắc nghiệm. Nạp lười, chỉ tải khi Cu Tít gửi thẻ,
 * nên mọi thứ riêng của thẻ (chữ giao diện, kiểu, cách dựng uiAction) nằm ở đây để không phình chunk chat.
 * Chỉ dựng chữ (Nguyên tắc 6). Đúng/sai tính ngay trên máy, hiện bằng dấu và chữ chứ không chỉ bằng màu.
 */
import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { AgentUIBlock, UiAction } from '@vietlearning/contracts/api';
import { EventBus } from '@vietlearning/shared';
import { defineMessages } from '@vietlearning/state';
import { sanitizeAgentBlocks } from '@vietlearning/ui/agent-blocks';
import { SendIcon } from './icons';
import type { ChatMessage } from './useChatSession';

export interface CardChat {
  messages: ChatMessage[];
  /** AI đang trả lời hoặc hết lượt hôm nay */
  locked: boolean;
  /** thẻ nạp lười hiện sau chữ, nên báo để khung chat cuộn theo (nếu người học đang ở cuối) */
  shown: () => void;
  send: (text: string, opts: { uiAction: UiAction }) => void;
}

const { useT } = defineMessages(
  { quick: 'Gợi ý trả lời', pick: 'Chọn câu để gửi', retry: 'Mình xem lại nhé!', right: 'Đúng rồi!', wrong: 'Chưa đúng.', correct: 'Đáp án đúng', yours: 'Bạn chọn' },
  { quick: 'Suggested replies', pick: 'Choose a reply to send', retry: 'Let’s look at why.', right: 'Correct!', wrong: 'Not quite.', correct: 'Correct answer', yours: 'Your answer' }
);

// Kiểu riêng nằm trong chunk thẻ, không tải cùng CSS chat khi cuộc trò chuyện chỉ có chữ.
const label: CSSProperties = { font: '700 13px/1.3 var(--display)', color: 'var(--green)' };
const chip: CSSProperties = {
  maxWidth: '100%', minWidth: 0, minHeight: 44, padding: '5px 10px',
  font: '600 14px/1.35 var(--display)', overflowWrap: 'anywhere'
};
const replyChip: CSSProperties = {
  ...chip, borderColor: '#aac6b6', borderRadius: '14px 14px 4px 14px', color: 'var(--green)',
  background: 'var(--moss)', boxShadow: '0 1px 0 #aac6b6'
};
const option: CSSProperties = {
  ...chip, position: 'relative', padding: '4px', width: '100%', justifyContent: 'center', borderColor: '#bdc9bf',
  background: 'var(--paper)', fontSize: 17, boxShadow: '0 2px 0 var(--line)'
};
const mark: CSSProperties = {
  position: 'absolute', top: -5, right: 1, display: 'grid', placeItems: 'center', borderRadius: '50%',
  width: 17, height: 17, background: 'var(--card)', border: '1px solid currentColor', fontSize: 12
};
const MARK = {
  right: { borderColor: 'var(--green)', background: 'var(--moss)', color: 'var(--green)' },
  wrong: { borderColor: 'var(--rust)', background: 'var(--error)', color: 'var(--rust)' }
};

export default function InteractiveBlockView({ block: raw, messageId, chat }: { block: AgentUIBlock; messageId: string; chat: CardChat }) {
  const t = useT();
  const sent = useRef(false);
  useLayoutEffect(() => chat.shown(), []); // chỉ lúc thẻ hiện ra
  // Thẻ có thể đến từ lịch sử lưu trên máy: kiểm lại trước khi dựng
  const [block] = sanitizeAgentBlocks([raw]);
  if (!block || (block.type !== 'quick_replies' && block.type !== 'quiz_choice')) return null;

  const answered = chat.messages.find((m) => m.uiAction?.blockId === block.id)?.uiAction;
  const latest = [...chat.messages].reverse().find((m) => m.role === 'tutor')?.id === messageId;
  const locked = chat.locked || !latest;

  /** Phát `agent.ui.action` (đề bài 5.3) rồi gửi lại cho AI như một lượt mới, mỗi thẻ một lần */
  const answer = (text: string, uiAction: UiAction) => {
    if (sent.current) return;
    sent.current = true;
    EventBus.getInstance().emit('agent.ui.action', { blockId: uiAction.blockId, action: uiAction.action, payload: uiAction });
    chat.send(text, { uiAction });
  };

  if (block.type === 'quick_replies')
    // chip chỉ còn ở tin mới nhất và chưa dùng
    return latest && !answered ? (
      <div className="chat-chips" role="group" aria-label={t('quick')}>
        <span aria-hidden="true" style={{ ...label, width: '100%', display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ display: 'inline-flex' }}><SendIcon /></span>{t('pick')}
        </span>
        {block.payload.replies.map((reply) => (
          <button key={reply} type="button" lang="vi" className="chat-chip" style={replyChip} disabled={locked} onClick={() => answer(reply, { blockId: block.id, blockType: 'quick_replies', action: 'answer' })}>
            {reply}
          </button>
        ))}
      </div>
    ) : null;

  const { prompt, options, answerIndex, reason } = block.payload;
  const chosen = answered?.blockType === 'quiz_choice' ? answered.chosenIndex : undefined;
  const done = chosen !== undefined;
  return (
    <section className="chat-bub" aria-label={block.title} style={{ padding: 12, borderTop: '3px solid #95baa2' }}>
      <div style={label}>{block.title}</div>
      <h3 lang="vi" style={{ margin: '4px 0 12px', font: '800 20px/1.2 var(--display)' }}>{prompt}</h3>
      <div style={{ display: 'grid', gap: 8, gridTemplateColumns: options.every((o) => o.length <= 7)
        ? 'repeat(auto-fit,minmax(min(100%,48px),1fr))' : undefined }}>
        {options.map((text, i) => {
          const state = !done ? undefined : i === answerIndex ? 'right' : i === chosen ? 'wrong' : undefined;
          return (
            <button
              key={text}
              type="button"
              className="chat-chip"
              style={{ ...option, ...(state ? MARK[state] : {}), ...(done || locked ? { boxShadow: 'none' } : {}) }}
              disabled={done || locked}
              onClick={() => answer(text, { blockId: block.id, blockType: 'quiz_choice', action: 'answer', prompt, options, answerIndex, chosenIndex: i })}
            >
              {state && <span aria-hidden="true" style={mark}>{state === 'right' ? '✓' : '✗'}</span>}
              <span lang="vi">
                {text}
              </span>
              {state && <span className="sr-only">{state === 'right' ? t('correct') : t('yours')}</span>}
            </button>
          );
        })}
      </div>
      <div role="status">
        {done && (
          <div style={{ marginTop: 12, padding: '8px 10px', borderRadius: 10,
            background: chosen === answerIndex ? 'var(--moss)' : 'var(--error)', animation: 'chat-in var(--base) ease-out' }}>
            <strong style={{ display: 'block', font: '800 17px/1.3 var(--display)', color: chosen === answerIndex ? 'var(--green)' : 'var(--rust)' }}>
              {chosen === answerIndex ? t('right') : t('wrong') + ' ' + t('retry')}
            </strong>
            <span style={{ fontSize: 14, lineHeight: 1.5 }}>{reason}</span>
          </div>
        )}
      </div>
    </section>
  );
}
