import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgentUIBlock, UiAction, ChatCorrection, ChatHistoryItem, NewWord } from '@vietlearning/contracts/api';
import { EventBus } from '@vietlearning/shared';
import { learnerStore } from '@vietlearning/state';
import { sanitizeAgentBlocks } from '@vietlearning/ui/agent-blocks';
import { TurnStateMachine, type TurnState } from '../state/TurnStateMachine';
import type { Remaining } from '@vietlearning/contracts/api';
import { sendTurn, summarizeConversation, TurnError } from './chatClient';
import { messageForError } from './errors';

export interface ChatImage {
  /** JPEG base64 gửi cho AI — chỉ giữ trong RAM của phiên để gửi lại, không lưu vào kho lịch sử */
  base64: string;
  previewUrl: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'tutor';
  text: string;
  kind?: 'text' | 'voice' | 'image';
  image?: ChatImage;
  /** 'failed' = chưa gửi được (mất mạng, hết lượt…); vắng = đã gửi */
  status?: 'sent' | 'failed';
  errorText?: string;
  /** có hiện nút gửi lại không (hết lượt hôm nay thì thử lại vô ích) */
  canRetry?: boolean;
  correction?: ChatCorrection;
  blocks?: AgentUIBlock[];
  /** tin người học sinh ra khi bấm thẻ; thẻ nào đã trả lời được suy ra từ đây */
  uiAction?: UiAction;
  /** câu trả lời đang được stream */
  pending?: boolean;
  mock?: boolean;
}

/** Số lượt lịch sử gửi kèm mỗi yêu cầu, và chu kỳ tóm tắt (theo Global Constraints của kế hoạch) */
export const HISTORY_TURNS = 10;
export const SUMMARY_EVERY = 10;
const SUMMARY_HISTORY = 20;

/** Nơi lưu bền cuộc trò chuyện (IndexedDB qua `@vietlearning/state/chat-history`); tiêm vào để hook không phụ thuộc kho */
export interface ChatPersistence {
  appendMessage(m: { role: 'user' | 'tutor'; kind: 'text' | 'voice' | 'image'; text: string; status: 'sent' | 'failed'; blocks?: AgentUIBlock[]; uiAction?: UiAction }): Promise<{ id: string } | void>;
  promoteFailedUser(id: string): Promise<boolean>;
  setSummary(summary: string): Promise<unknown>;
}

let seq = 0;
const nextId = () => `m${++seq}`;

function newSessionId(): string {
  const c: Partial<Crypto> & Pick<Crypto, 'getRandomValues'> = crypto;
  if (c.randomUUID) return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

export interface UseChatOptions {
  scenarioId?: string;
  /** phương ngữ của kịch bản (nếu cố định), mặc định theo tùy chỉnh người học */
  dialect?: 'north' | 'central' | 'south';
  /** GĐ3: 'call' khi gọi thoại */
  mode?: 'chat' | 'call';
  onTurnDone?: (r: TurnDone) => void;
  /** Mở lại cuộc cũ: tin đã lưu (tối đa vài chục tin cuối), tóm tắt cũ, số lượt người dùng kể từ lần tóm tắt */
  initialMessages?: ChatMessage[];
  initialSummary?: string;
  initialTurnsSinceSummary?: number;
  store?: ChatPersistence;
  /** chat tự do: nhận thẻ bấm được (nhập vai, gọi thoại thì không) */
  interactive?: boolean;
}

export interface TurnDone {
  completedTasks: number[];
  correction?: ChatCorrection;
  reply: string;
  newWords: NewWord[];
  /** số lượt AI còn lại hôm nay (Gateway báo) */
  turnsLeft?: number;
  audioUrl?: string;
  remaining?: Remaining;
}

/**
 * Quản lý một buổi hội thoại: danh sách tin nhắn, trạng thái lượt (TurnStateMachine), luồng SSE.
 * Token được gộp theo khung hình (requestAnimationFrame) để không render lại mỗi từ.
 */
export function useChatSession({ scenarioId, dialect, mode, onTurnDone, initialMessages, initialSummary, initialTurnsSinceSummary = 0, store, interactive }: UseChatOptions = {}) {
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages ?? []);
  const [turnState, setTurnState] = useState<TurnState>('IDLE');
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<Remaining>();
  const machine = useRef<TurnStateMachine>();
  machine.current ??= new TurnStateMachine(setTurnState);
  const sessionId = useRef(newSessionId());
  const abortRef = useRef<AbortController | null>(null);
  const onDoneRef = useRef(onTurnDone);
  onDoneRef.current = onTurnDone;
  const storeRef = useRef(store);
  storeRef.current = store;
  // ID bản ghi failed của chữ người học: giữ nguyên bản ghi nếu gửi lại thành công (kể cả khi đã nạp từ kho).
  const savedFailed = useRef(new Map<string, Promise<string | undefined>>(initialMessages?.filter((m) => m.role === 'user' && m.status === 'failed').map((m) => [m.id, Promise.resolve(m.id)] as const)));
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const summaryRef = useRef(initialSummary);
  const turnsSinceRef = useRef(initialTurnsSinceSummary);
  const summarizing = useRef(false);

  // Rời màn hình: hủy lượt đang chạy
  useEffect(() => () => abortRef.current?.abort(), []);

  /** Chạy một lượt. `existingId` = gửi lại tin đã có (không thêm tin người dùng mới). */
  const run = useCallback(
    async (rawText: string, opts: { image?: ChatImage; kind?: 'text' | 'voice' | 'image'; existingId?: string; retry?: boolean; uiAction?: UiAction } = {}) => {
      const text = rawText.trim().slice(0, 500);
      const m = machine.current!;
      if (!text || m.isBusy()) return;
      setError(null);
      setErrorCode(null);

      const userId = opts.existingId ?? nextId();
      const kind = opts.kind ?? (opts.image ? 'image' : 'text');
      // Bỏ cả hai tin thuộc lượt mẫu: không gửi nội dung giả lập vào ngữ cảnh của AI thật.
      const prior = messagesRef.current.filter((x) => x.id !== userId && !x.pending && !x.mock && x.text && x.status !== 'failed');
      const toHistory = (list: ChatMessage[], n: number): ChatHistoryItem[] =>
        list.filter((x) => x.text).slice(-n).map((x) => ({ role: x.role, text: x.text.slice(0, 500) }));
      const history = toHistory(prior, HISTORY_TURNS);
      const tutorId = nextId();
      setMessages((list): ChatMessage[] => [
        ...(opts.existingId
          ? list.map((x) => (x.id === userId ? { ...x, status: 'sent' as const, errorText: undefined, canRetry: undefined, mock: undefined, correction: undefined } : x))
          : [...list, { id: userId, role: 'user' as const, text, kind, image: opts.image, status: 'sent' as const, uiAction: opts.uiAction }]),
        { id: tutorId, role: 'tutor' as const, text: '', pending: true }
      ]);

      const { profile, preferences } = learnerStore.getState();
      const controller = new AbortController();
      abortRef.current = controller;
      m.transition('UPLOADING');
      // Host (bong bóng Cu Tít) nghe sự kiện này để hiện "đang suy nghĩ"
      EventBus.getInstance().emit('cutit:thinking', { thinking: true });

      let buffer = '';
      let frame = 0;
      let correction: ChatCorrection | undefined;
      let blocks: AgentUIBlock[] | undefined;
      const flush = () => {
        frame = 0;
        if (!buffer) return;
        const chunk = buffer;
        buffer = '';
        setMessages((list) => list.map((x) => (x.id === tutorId ? { ...x, text: x.text + chunk } : x)));
      };
      // Giữ đúng chữ người học tự nhập khi chưa có AI thật. Không lưu bản chép giọng/ảnh,
      // câu có sẵn do thẻ AI tạo, hoặc lần người học chủ động hủy. Cùng ID chỉ ghi một lần.
      const archiveFailedText = () => {
        const st = storeRef.current;
        if (!st || kind !== 'text' || opts.uiAction || savedFailed.current.has(userId)) return;
        const pending = st.appendMessage({ role: 'user', kind, text, status: 'failed' })
          .then((row) => row ? row.id : undefined).catch(() => undefined);
        savedFailed.current.set(userId, pending);
        void pending.then((id) => { if (!id && savedFailed.current.get(userId) === pending) savedFailed.current.delete(userId); });
      };

      try {
        const done = await sendTurn(
          {
            sessionId: sessionId.current,
            userText: text,
            targetDialect: dialect ?? preferences.dialect,
            learnerLevel: profile.level,
            correctionLevel: preferences.correctionLevel,
            persona: preferences.persona,
            explanationLanguage: preferences.uiLanguage,
            scenarioId,
            history,
            summary: summaryRef.current || undefined,
            imageBase64: opts.image?.base64,
            mode,
            interactive: interactive && !scenarioId,
            uiAction: opts.uiAction
          },
          (e) => {
            m.transition('STREAMING');
            if (e.type === 'token') {
              buffer += e.text;
              frame ||= requestAnimationFrame(flush);
            } else if (e.type === 'correction') {
              // Chưa biết lượt thật hay mẫu: giữ lời sửa/thẻ hành động đến done thật.
              correction = e.correction;
            } else if (e.type === 'blocks') {
              blocks = sanitizeAgentBlocks(e.blocks);
              // Nạp trước riêng chunk tĩnh của thẻ bấm được để không chờ thêm sau done.
              // Không dựng component/hiện dữ liệu hay mở hành động trước khi biết lượt thật.
              if (interactive && blocks.some((b) => b.type === 'quiz_choice' || b.type === 'quick_replies')) {
                void import('./InteractiveBlockView').catch(() => undefined);
              }
            }
          },
          controller.signal
        );
        cancelAnimationFrame(frame);
        buffer = '';
        if (done.remaining) setRemaining(done.remaining);
        // Gateway cũ có thể trả câu mẫu thay cho AI chưa sẵn sàng. Bỏ cả lời đáp chưa xác thực
        // (kể cả phần chữ đã stream) và dùng đường lỗi/thử lại sẵn có; không ghi thành tích hay ngữ cảnh.
        if (done.mock) throw new TurnError('unavailable', messageForError({ kind: 'unavailable' }, preferences.uiLanguage).text);
        // Chỉ công bố sửa lỗi/thẻ hành động sau khi nhận done thật; chữ đáp vẫn stream như trước.
        setMessages((list) => list.map((x) => x.id === userId ? { ...x, correction } :
          x.id === tutorId ? { ...x, text: done.reply, pending: false, mock: false, blocks } : x));
        m.transition('IDLE');
        // Trắc nghiệm tính đúng/sai thật; câu gợi ý do AI soạn sẵn thì không tính là người học tự nói
        const a = opts.uiAction;
        if (a?.blockType !== 'quick_replies') learnerStore.getState().recordAttempt('conversation', a ? a.chosenIndex === a.answerIndex : !correction);

        // Lưu bền (chỉ chữ) rồi cân nhắc tóm tắt; lỗi lưu không làm hỏng lượt
        const st = storeRef.current;
        const stored = st ? (async () => {
          const failedId = await savedFailed.current.get(userId);
          if (!failedId || !(await st.promoteFailedUser(failedId))) {
            await st.appendMessage({ role: 'user', kind, text, status: 'sent', uiAction: a });
          }
          savedFailed.current.delete(userId);
          await st.appendMessage({ role: 'tutor', kind: 'text', text: done.reply.slice(0, 500), status: 'sent', blocks: blocks?.filter((b) => b.type === 'quiz_choice') });
        })() : Promise.resolve();
        void stored.catch(() => undefined);
        turnsSinceRef.current += 1;
        // Tóm tắt nền: lỗi/AI bận ⇒ giữ tóm tắt cũ, không báo lỗi, bộ đếm giữ nguyên nên thử lại ở lượt sau
        if (turnsSinceRef.current >= SUMMARY_EVERY && !summarizing.current) {
          summarizing.current = true;
          void summarizeConversation({
            sessionId: sessionId.current,
            previousSummary: summaryRef.current,
            history: toHistory([...prior, { id: userId, role: 'user', text }, { id: tutorId, role: 'tutor', text: done.reply }], SUMMARY_HISTORY),
            explanationLanguage: learnerStore.getState().preferences.uiLanguage
          })
            .then(async (summary) => {
              // Không reset bộ đếm trong kho trước khi lượt thật vừa gửi được ghi/promote.
              await stored;
              summaryRef.current = summary;
              turnsSinceRef.current = 0;
              await storeRef.current?.setSummary(summary);
            })
            .catch(() => undefined)
            .finally(() => {
              summarizing.current = false;
            });
        }
        onDoneRef.current?.({ completedTasks: done.completedTasks, correction, reply: done.reply, newWords: done.newWords, turnsLeft: done.turnsLeft, audioUrl: done.audioUrl, remaining: done.remaining });
      } catch (err) {
        cancelAnimationFrame(frame);
        m.reset();
        const te = err instanceof TurnError ? err : null;
        const aborted = controller.signal.aborted && !te;
        const info = aborted ? { text: '', retry: true } : messageForError(te ?? { kind: 'server' }, preferences.uiLanguage);
        // Bỏ chỗ trống của gia sư; tin của người học ở lại, đánh dấu chưa gửi được (ảnh còn trong RAM để gửi lại)
        setMessages((list) => list.filter((x) => x.id !== tutorId).map((x) => (x.id === userId ? { ...x, status: 'failed' as const, errorText: info.text, canRetry: info.retry } : x)));
        if (aborted) return; // người dùng hủy / rời màn hình
        archiveFailedText();
        // `error` giữ câu cũ của TurnError: màn nhập vai và màn gọi (ChatPanel/CallScreen) vẫn dựa vào chữ này; chat mới dùng `errorText` theo mã
        setError(te?.message ?? info.text);
        setErrorCode(te ? (te.code ?? te.kind) : null);
      } finally {
        EventBus.getInstance().emit('cutit:thinking', { thinking: false });
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [scenarioId, dialect, mode, interactive]
  );

  const send: (text: string, opts?: { image?: ChatImage; kind?: 'text' | 'voice' | 'image'; retry?: boolean; uiAction?: UiAction }) => Promise<void> = run;

  /** Gửi lại một tin chưa gửi được (giữ nguyên vị trí và ảnh) */
  const resend = useCallback(
    (id: string) => {
      const target = messagesRef.current.find((x) => x.id === id && x.role === 'user' && x.status === 'failed');
      if (target) return run(target.text, { image: target.image, kind: target.kind, existingId: id, uiAction: target.uiAction });
    },
    [run]
  );

  /** Tương thích ChatPanel cũ: gửi lại tin người dùng chưa gửi được gần nhất */
  const retry = useCallback(() => {
    const last = [...messagesRef.current].reverse().find((x) => x.role === 'user' && x.status === 'failed');
    if (last) void resend(last.id);
  }, [resend]);

  const cancel = useCallback(() => abortRef.current?.abort(), []);

  return { messages, turnState, busy: turnState !== 'IDLE', error, errorCode, remaining, send, resend, retry, cancel };
}
