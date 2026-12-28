import { useEffect, useRef, useState } from 'react';
import { GatewayRequestError } from '@vietlearning/api-client';
import type {
  AgentUIBlock,
  ChatCorrection,
  ChatHistoryItem,
  Remaining,
  UiAction,
} from '@vietlearning/contracts/api/chat';
import { sanitizeAgentBlocks } from '../../../../packages/ui/src/agent-blocks/sanitize';
import { getUiLanguage } from '../i18n';
import { chatFailure } from './chatFailure';
import { chatOwner, sendTurn, summarize } from './chatGateway';

export type ChatImage = { base64: string; uri: string };
export type Message = {
  id: number;
  role: 'user' | 'tutor';
  text: string;
  pending?: boolean;
  mock?: boolean;
  failure?: ReturnType<typeof chatFailure>;
  correction?: ChatCorrection;
  blocks?: AgentUIBlock[];
  uiAction?: UiAction;
  image?: ChatImage;
};
export type Conversation = {
  id: string;
  messages: Message[];
  summary?: string;
  turnsSince: number;
};

// Mã tương quan cuộc chat, độc lập với thông tin xác thực của phiên.
function newConversation(): Conversation {
  const id = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => {
    const digit = Math.floor(Math.random() * 16);
    return (ch === 'x' ? digit : (digit & 3) | 8).toString(16);
  });
  return { id, messages: [], turnsSince: 0 };
}

let sequence = 0;

function context(messages: Message[], limit: number): ChatHistoryItem[] {
  return messages
    .filter(message => !message.pending && !message.failure && !message.mock && message.text)
    .slice(-limit)
    .map(({ role, text }) => ({ role, text: text.slice(0, 500) }));
}

export function useConversation() {
  const [conversation, setConversation] = useState(newConversation);
  const current = useRef(conversation);
  const saved = useRef<Conversation[]>([]);
  const [remaining, setRemaining] = useState<Remaining>();
  const [phase, setPhase] = useState<'sending' | 'replying'>();
  const active = useRef<AbortController | null>(null);
  const summaryRequest = useRef<AbortController | null>(null);
  const ownerId = useRef<string | undefined>(undefined);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      active.current?.abort();
      summaryRequest.current?.abort();
    };
  }, []);

  function publish(next: Conversation) {
    current.current = next;
    if (mounted.current) setConversation(next);
  }

  function updateMessages(update: (messages: Message[]) => Message[]) {
    publish({ ...current.current, messages: update(current.current.messages) });
  }

  function switchConversation(next: Conversation) {
    if (active.current || next.id === current.current.id) return;
    summaryRequest.current?.abort();
    summaryRequest.current = null;
    const previous = current.current;
    saved.current = saved.current.filter(item => item.id !== next.id);
    if (previous.messages.length) saved.current.unshift(previous);
    publish(next);
  }

  function send(
    raw: string,
    options: {
      existing?: Message;
      image?: ChatImage;
      uiAction?: UiAction;
    } = {},
  ) {
    const text = raw.trim().slice(0, 500);
    if (!mounted.current || !text || active.current) return false;
    const controller = new AbortController();
    active.current = controller;
    setPhase('sending');
    const user: Message = {
      id: options.existing?.id ?? ++sequence,
      role: 'user',
      text,
      image: options.existing?.image ?? options.image,
      uiAction: options.existing?.uiAction ?? options.uiAction,
    };
    const tutor: Message = {
      id: ++sequence,
      role: 'tutor',
      text: '',
      pending: true,
    };
    const previous = current.current;
    const prior = previous.messages.filter(message => message.id !== user.id);
    const queued = (messages: Message[]) => [
      ...(options.existing
        ? messages.map(message => (message.id === user.id ? user : message))
        : [...messages, user]),
      tutor,
    ];
    updateMessages(queued);

    void (async () => {
      let frame: number | undefined;
      let tokens = '';
      let correction: ChatCorrection | undefined;
      let blocks: AgentUIBlock[] | undefined;
      try {
        const owner = await chatOwner();
        if (controller.signal.aborted) throw new Error('Đã dừng');
        if (ownerId.current && ownerId.current !== owner.userId) {
          summaryRequest.current?.abort();
          summaryRequest.current = null;
          saved.current = [];
          setRemaining(undefined);
          publish({ ...newConversation(), messages: [user, tutor] });
        }
        ownerId.current = owner.userId;
        const thread = current.current;
        const history = thread.id === previous.id ? context(prior, 10) : [];
        const done = await sendTurn(
          owner,
          {
            sessionId: thread.id,
            userText: text,
            history,
            summary: thread.summary,
            imageBase64: user.image?.base64,
            uiAction: user.uiAction,
          },
          event => {
            if (controller.signal.aborted) return;
            setPhase('replying');
            if (event.type === 'token') {
              tokens += event.text;
              frame ??= requestAnimationFrame(() => {
                const chunk = tokens;
                tokens = '';
                frame = undefined;
                updateMessages(list =>
                  list.map(message =>
                    message.id === tutor.id
                      ? { ...message, text: message.text + chunk }
                      : message,
                  ),
                );
              });
            } else if (event.type === 'correction') {
              correction = event.correction;
            } else if (event.type === 'blocks') {
              // Chỉ hiển thị thẻ có thể tương tác sau khi nhận done thật.
              blocks = sanitizeAgentBlocks(event.blocks);
            }
          },
          controller.signal,
        );
        if (controller.signal.aborted) throw new Error('Đã dừng');
        if (frame !== undefined) cancelAnimationFrame(frame);
        // Gateway cũ vẫn có thể phát kết quả giả. Giữ tin của người học để
        // thử lại, không đưa câu trả lời, sửa lỗi hay thẻ giả vào lịch sử.
        if (done.mock !== false)
          throw new GatewayRequestError('unavailable', 'Gia sư chưa sẵn sàng', 503, 'llm_busy');
        updateMessages(list =>
          list.map(message =>
            message.id === tutor.id
              ? {
                  ...message,
                  text: done.reply,
                  pending: false,
                  mock: false,
                  blocks,
                }
              : message.id === user.id
                ? { ...message, correction }
                : message,
          ),
        );
        if (done.remaining) setRemaining(done.remaining);

        const completed = {
          ...current.current,
          turnsSince: current.current.turnsSince + 1,
        };
        publish(completed);
        if (completed.turnsSince >= 10 && !summaryRequest.current) {
          const task = new AbortController();
          summaryRequest.current = task;
          void summarize(
            owner,
            {
              sessionId: completed.id,
              history: context(completed.messages, 20),
              previousSummary: completed.summary,
              explanationLanguage: getUiLanguage(),
            },
            task.signal,
          )
            .then(({ summary }) => {
              if (!task.signal.aborted && current.current.id === completed.id) {
                publish({
                  ...current.current,
                  summary,
                  turnsSince: current.current.turnsSince - completed.turnsSince,
                });
              }
            })
            .catch(() => undefined)
            .finally(() => {
              if (summaryRequest.current === task)
                summaryRequest.current = null;
            });
        }
      } catch (error) {
        if (frame !== undefined) cancelAnimationFrame(frame);
        const failure = controller.signal.aborted
          ? { text: '', retry: true }
          : chatFailure(error);
        updateMessages(list =>
          list
            .filter(message => message.id !== tutor.id)
            .map(message =>
              message.id === user.id ? { ...user, failure } : message,
            ),
        );
      } finally {
        active.current = null;
        if (mounted.current) setPhase(undefined);
      }
    })();
    return true;
  }

  return {
    conversation,
    phase,
    remaining,
    send,
    cancel: () => active.current?.abort(),
    list: () =>
      [current.current, ...saved.current].filter(
        thread => thread.messages.length,
      ),
    open: switchConversation,
    newChat: () => switchConversation(newConversation()),
  };
}
