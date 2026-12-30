import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgentUIBlock, UiAction, ChatCorrection, ChatHistoryItem, NewWord } from '@vietlearning/contracts/api';
import { EventBus } from '@vietlearning/shared';
import { learnerStore } from '@vietlearning/state';
import { TurnStateMachine, type TurnState } from '../state/TurnStateMachine';
import type { Remaining } from '@vietlearning/contracts/api';
import { sendTurn, TurnError } from './chatClient';
import { messageForError } from './errors';
import type { ChatPersistence } from './persistence';
import type { ChatOwnerLease } from './chatOwnerScope';
import { useChatOwnerScope, type ChatOwnerBinding } from './useChatOwnerScope';
export type { ChatPersistence } from './persistence';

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

let seq = 0;
const nextId = () => `m${++seq}`;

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
  storeForOwner?: (lease: ChatOwnerLease) => ChatPersistence | undefined;
  ownerScope?: ChatOwnerBinding;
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
export function useChatSession({ scenarioId, dialect, mode, onTurnDone, initialMessages, initialSummary, initialTurnsSinceSummary = 0, store, storeForOwner, ownerScope: suppliedOwner, interactive }: UseChatOptions = {}) {
  const ownerScope = useChatOwnerScope(suppliedOwner);
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages ?? []);
  const [turnState, setTurnState] = useState<TurnState>('IDLE');
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<Remaining>();
  const machine = useRef<TurnStateMachine>();
  machine.current ??= new TurnStateMachine(setTurnState);
  const sessionId = useRef<string>();
  const abortRef = useRef<AbortController | null>(null);
  const callbacks = useRef({ onTurnDone, store, storeForOwner });
  callbacks.current = { onTurnDone, store, storeForOwner };
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const summaryRef = useRef(initialSummary);
  const turnsSinceRef = useRef(initialTurnsSinceSummary);
  const summaryRequest = useRef<AbortController>();
  const sessionRevision = useRef(ownerScope.snapshot().revision);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const unsubscribe = ownerScope.subscribe(() => {
      const revision = ownerScope.snapshot().revision;
      if (revision === sessionRevision.current) return;
      sessionRevision.current = revision;
      abortRef.current?.abort();
      abortRef.current = null;
      summaryRequest.current?.abort();
      summaryRequest.current = undefined;
      messagesRef.current = [];
      summaryRef.current = undefined;
      turnsSinceRef.current = 0;
      sessionId.current = undefined;
      machine.current?.reset();
      setMessages([]);
      setRemaining(undefined);
      setError(null);
      setErrorCode(null);
      EventBus.getInstance().emit('cutit:thinking', { thinking: false });
    });
    return () => {
      mounted.current = false;
      unsubscribe();
      abortRef.current?.abort();
      summaryRequest.current?.abort();
    };
  }, [ownerScope]);

  /** Chạy một lượt. `existingId` = gửi lại tin đã có (không thêm tin người dùng mới). */
  const run = useCallback(
    async (rawText: string, opts: { image?: ChatImage; kind?: 'text' | 'voice' | 'image'; existingId?: string; retry?: boolean; uiAction?: UiAction } = {}) => {
      const text = rawText.trim().slice(0, 500);
      const m = machine.current!;
      const revision = sessionRevision.current;
      if (!mounted.current || revision !== ownerScope.snapshot().revision || !text || m.isBusy()) return;
      setError(null);
      setErrorCode(null);

      const userId = opts.existingId ?? nextId();
      const kind = opts.kind ?? (opts.image ? 'image' : 'text');
      // Bỏ cả hai tin thuộc lượt mẫu: không gửi nội dung giả lập vào ngữ cảnh của AI thật.
      const prior = messagesRef.current.filter((x) => x.id !== userId && !x.pending && !x.mock && x.status !== 'failed');
      const toHistory = (list: Pick<ChatMessage, 'role' | 'text'>[], n: number): ChatHistoryItem[] =>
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
      let pendingBlocks: Promise<AgentUIBlock[] | undefined> | undefined;
      let lease: ChatOwnerLease | undefined;
      let writer: ChatPersistence | undefined;
      const live = () => !!lease && mounted.current && abortRef.current === controller && !controller.signal.aborted && ownerScope.current(lease);
      const flush = () => {
        frame = 0;
        if (!buffer || !live()) return;
        const chunk = buffer;
        buffer = '';
        setMessages((list) => list.map((x) => (x.id === tutorId ? { ...x, text: x.text + chunk } : x)));
      };

      try {
        lease = await ownerScope.acquire(revision);
        if (!live()) throw new DOMException('Aborted', 'AbortError');
        writer = callbacks.current.storeForOwner?.(lease) ?? callbacks.current.store;
        const thread = sessionId.current ??= ownerScope.sessionId();
        const done = await sendTurn(
          {
            sessionId: thread,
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
            if (!live()) return;
            m.transition('STREAMING');
            if (e.type === 'token') {
              buffer += e.text;
              frame ||= requestAnimationFrame(flush);
            } else if (e.type === 'correction') {
              // Chưa biết lượt thật hay mẫu: giữ lời sửa/thẻ hành động đến done thật.
              correction = e.correction;
            } else if (e.type === 'blocks') {
              // Chỉ tải bộ kiểm tra/thẻ bấm khi Gateway thực sự gửi khối dữ liệu.
              pendingBlocks = import('./chatBlocks').then(m => m.prepareBlocks(e.blocks, interactive)).catch(() => undefined);
            }
          },
          controller.signal,
          ownerScope.token(lease, controller.signal)
        );
        const blocks = pendingBlocks ? await pendingBlocks : undefined;
        if (!live() || !await ownerScope.check(lease) || !live()) throw new DOMException('Aborted', 'AbortError');
        cancelAnimationFrame(frame);
        buffer = '';
        if (done.remaining) setRemaining(done.remaining);
        // Gateway cũ có thể trả câu mẫu thay cho AI chưa sẵn sàng. Bỏ cả lời đáp chưa xác thực
        // (kể cả phần chữ đã stream) và dùng đường lỗi/thử lại sẵn có; không ghi thành tích hay ngữ cảnh.
        if (done.mock) throw new TurnError('unavailable', '');
        // Chỉ công bố sửa lỗi/thẻ hành động sau khi nhận done thật; chữ đáp vẫn stream như trước.
        setMessages((list) => list.map((x) => x.id === userId ? { ...x, correction } :
          x.id === tutorId ? { ...x, text: done.reply, pending: false, mock: false, blocks } : x));
        m.transition('IDLE');
        // Trắc nghiệm tính đúng/sai thật; câu gợi ý do AI soạn sẵn thì không tính là người học tự nói
        const a = opts.uiAction;
        if (a?.blockType !== 'quick_replies') learnerStore.getState().recordAttempt('conversation', a ? a.chosenIndex === a.answerIndex : !correction);

        // Lưu bền (chỉ chữ) rồi cân nhắc tóm tắt; lỗi lưu không làm hỏng lượt
        const stored = writer?.appendTurn(userId, kind, text, done.reply, a, blocks);
        void stored?.catch(() => undefined);
        turnsSinceRef.current += 1;
        // Tóm tắt nền: lỗi/AI bận ⇒ giữ tóm tắt cũ, không báo lỗi, bộ đếm giữ nguyên nên thử lại ở lượt sau
        if (turnsSinceRef.current >= SUMMARY_EVERY && !summaryRequest.current) {
          const task = new AbortController();
          const summaryOwner = lease;
          const still = () => mounted.current && !task.signal.aborted && sessionId.current === thread && ownerScope.current(summaryOwner);
          summaryRequest.current = task;
          void ownerScope.summarize(summaryOwner, {
            sessionId: thread,
            previousSummary: summaryRef.current,
            history: toHistory([...prior, { role: 'user', text }, { role: 'tutor', text: done.reply }], SUMMARY_HISTORY),
            explanationLanguage: learnerStore.getState().preferences.uiLanguage
          }, task.signal)
            .then(async (summary) => {
              await stored;
              if (!still() || !await ownerScope.check(summaryOwner) || !still()) return;
              // Chỉ cập nhật cuộc và kho đã được gắn với chính chủ trước khi gửi.
              summaryRef.current = summary;
              turnsSinceRef.current = 0;
              await writer?.setSummary(summary);
            })
            .catch(() => undefined)
            .finally(() => {
              if (summaryRequest.current === task) summaryRequest.current = undefined;
            });
        }
        callbacks.current.onTurnDone?.({ completedTasks: done.completedTasks, correction, reply: done.reply, newWords: done.newWords, turnsLeft: done.turnsLeft, audioUrl: done.audioUrl, remaining: done.remaining });
      } catch (err) {
        cancelAnimationFrame(frame);
        if (!mounted.current || revision !== sessionRevision.current || abortRef.current !== controller) return;
        m.reset();
        const te = err instanceof TurnError ? err : null;
        const aborted = controller.signal.aborted && !te;
        const info = aborted ? { text: '', retry: true } : messageForError(te ?? { kind: 'server' }, preferences.uiLanguage);
        // Bỏ chỗ trống của gia sư; tin của người học ở lại, đánh dấu chưa gửi được (ảnh còn trong RAM để gửi lại)
        setMessages((list) => list.filter((x) => x.id !== tutorId).map((x) => (x.id === userId ? { ...x, status: 'failed' as const, errorText: info.text, canRetry: info.retry } : x)));
        if (aborted) return; // người dùng hủy / rời màn hình
        if (lease && ownerScope.current(lease)) void writer?.archiveFailedText(userId, kind, text, opts.uiAction).catch(() => undefined);
        // `error` giữ câu cũ của TurnError: màn nhập vai và màn gọi (ChatPanel/CallScreen) vẫn dựa vào chữ này; chat mới dùng `errorText` theo mã
        setError(te?.message || info.text);
        setErrorCode(te ? (te.code ?? te.kind) : null);
      } finally {
        if (abortRef.current === controller) {
          EventBus.getInstance().emit('cutit:thinking', { thinking: false });
          abortRef.current = null;
        }
      }
    },
    [scenarioId, dialect, mode, interactive, ownerScope]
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
