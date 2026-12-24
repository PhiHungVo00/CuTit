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
  { quick: 'Gợi ý trả lời', right: 'Đúng rồi!', wrong: 'Chưa đúng.', correct: 'Đáp án đúng', yours: 'Bạn chọn' },
  { quick: 'Suggested replies', right: 'Correct!', wrong: 'Not quite.', correct: 'Correct answer', yours: 'Your answer' }
);

const option: CSSProperties = { display: 'flex', width: '100%', marginTop: 8 };
const MARK = {
  right: { borderColor: 'var(--green)', background: 'var(--moss)' },
  wrong: { borderColor: 'var(--rust)', background: 'var(--error)' }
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
        {block.payload.replies.map((reply) => (
          <button key={reply} type="button" lang="vi" className="chat-chip" disabled={locked} onClick={() => answer(reply, { blockId: block.id, blockType: 'quick_replies', action: 'answer' })}>
            {reply}
          </button>
        ))}
      </div>
    ) : null;

  const { prompt, options, answerIndex, reason } = block.payload;
  const chosen = answered?.blockType === 'quiz_choice' ? answered.chosenIndex : undefined;
  const done = chosen !== undefined;
  return (
    <section className="chat-bub" aria-label={block.title}>
      <small>{block.title}</small>
      <b lang="vi">{prompt}</b>
      {options.map((text, i) => {
        const state = !done ? undefined : i === answerIndex ? 'right' : i === chosen ? 'wrong' : undefined;
        return (
          <button
            key={text}
            type="button"
            className="chat-chip"
            style={{ ...option, ...(state ? MARK[state] : { opacity: done || locked ? 0.55 : 1 }) }}
            disabled={done || locked}
            onClick={() => answer(text, { blockId: block.id, blockType: 'quiz_choice', action: 'answer', prompt, options, answerIndex, chosenIndex: i })}
          >
            {state && <span aria-hidden="true">{state === 'right' ? '✓' : '✗'}</span>}
            <span lang="vi" style={{ flex: 1 }}>
              {text}
            </span>
            {state && <small style={{ margin: 0, color: 'inherit' }}>{state === 'right' ? t('correct') : t('yours')}</small>}
          </button>
        );
      })}
      <div role="status">
        {done && <b style={{ display: 'block', marginTop: 10 }}>{chosen === answerIndex ? t('right') : t('wrong')}</b>}
        {done && <span style={{ fontSize: 14 }}>{reason}</span>}
      </div>
    </section>
  );
}
