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
import { chatOwner, sendTurn, summarize, type Done } from './chatGateway';
import { session, type AuthUser } from '../auth/session';
import { cameraCurrent, cameraDenied, cameraOwnerMatches, confirmCamera, onCameraInvalidated, rejectCamera, type CameraAccess } from './cameraConsent';
import { appendRealChatTurn, deleteChatHistory, listChatHistory, saveChatSummary, type HistoryThread } from './historyStore';
type Owner = Pick<AuthUser, 'userId' | 'kind'>;
const sameOwner = (a?: Owner | null, b?: Owner | null) => !!a && !!b && a.userId === b.userId && a.kind === b.kind;

export type ChatImage = { base64: string; uri: string; access?: CameraAccess };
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
  imageDiscarded?: boolean;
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

export type ConversationOptions = {
  /** 'call' = gọi theo lượt: báo mode cho Gateway và không lưu vào lịch sử trò chuyện, như web. */
  mode?: 'chat' | 'call';
  onTurnDone?: (done: Done) => void;
  onTurnFailed?: (failure: { text: string; quota: boolean }) => void;
};

export function useConversation(options: ConversationOptions = {}) {
  const calling = options.mode === 'call';
  const listeners = useRef(options);
  listeners.current = options;
  const [conversation, setConversation] = useState(newConversation);
  const current = useRef(conversation);
  const [rows, setRows] = useState<HistoryThread[]>([]);
  const [historyStatus, setHistoryStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [scopeVersion, setScopeVersion] = useState(0);
  const owner = useRef<Owner | undefined>(undefined);
  const generation = useRef(0);
  const awaitingOwner = useRef<AbortController | null>(null);
  const [remaining, setRemaining] = useState<Remaining>();
  const [phase, setPhase] = useState<'sending' | 'replying'>();
  const active = useRef<AbortController | null>(null);
  const activeImage = useRef<AbortController | null>(null);
  const summaryRequest = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const renderedRevision = generation.current;
  const renderedOwner = owner.current;

  useEffect(() => {
    mounted.current = true;
    const identify = async () => {
      const revision = generation.current;
      try {
        const info = await session.info();
        if (!mounted.current || generation.current !== revision || awaitingOwner.current) return;
        if (info && !session.blockedReason()) {
          owner.current = info;
          await refreshHistory(info, revision);
        } else {
          setRows([]);
          setHistoryStatus('ready');
        }
      } catch {
        if (mounted.current && generation.current === revision) setHistoryStatus('error');
      }
    };
    const unsubscribe = session.onUserChange(event => {
      // Khách được tạo lười bởi chính lượt đầu tiên: chưa hề có lịch sử cũ.
      if (event.reason === 'guest' && !owner.current && awaitingOwner.current) return;
      generation.current++;
      active.current?.abort();
      active.current = null;
      awaitingOwner.current = null;
      summaryRequest.current?.abort();
      summaryRequest.current = null;
      owner.current = undefined;
      publish(newConversation());
      setRows([]);
      setRemaining(undefined);
      setPhase(undefined);
      setHistoryStatus('loading');
      setScopeVersion(v => v + 1);
      // Kể cả phiên hết hạn: ẩn ngay, không tự xóa dữ liệu được giữ.
      void identify();
    });
    const offCamera = onCameraInvalidated(() => {
      activeImage.current?.abort();
      if (current.current.messages.some(m => m.image)) updateMessages(list => list.map(m => m.image ? {
        ...m, image: undefined, imageDiscarded: true, ...(m.failure ? { failure: { ...m.failure, retry: false } } : {}),
      } : m));
    });
    void identify();
    return () => {
      mounted.current = false;
      generation.current++;
      active.current?.abort();
      summaryRequest.current?.abort();
      unsubscribe();
      offCamera();
    };
  }, []);

  function isCurrent(expected: Owner, revision: number) {
    return mounted.current && generation.current === revision &&
      sameOwner(owner.current, expected) && !session.blockedReason();
  }
  async function refreshHistory(expected = owner.current, revision = generation.current) {
    if (!expected || !isCurrent(expected, revision)) return;
    try {
      const list = await listChatHistory(expected.userId, () => isCurrent(expected, revision));
      if (isCurrent(expected, revision)) {
        setRows(list);
        setHistoryStatus('ready');
      }
    } catch {
      if (isCurrent(expected, revision)) setHistoryStatus('error');
    }
  }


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
    // Chỉ mở những lượt thực đã lưu; không mang theo tin chờ/ảnh của cuộc cũ.
    sequence = Math.max(sequence, ...next.messages.map(m => m.id));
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
    if (!mounted.current || renderedRevision !== generation.current || !text || active.current) return false;
    const proposedImage = options.existing?.image ?? options.image;
    if (options.existing?.imageDiscarded || (proposedImage && !cameraCurrent(proposedImage.access))) return false;
    const controller = new AbortController();
    if (proposedImage) activeImage.current = controller;
    const revision = generation.current;
    const originalOwner = owner.current;
    active.current = controller;
    awaitingOwner.current = controller;
    setPhase('sending');
    const user: Message = {
      id: options.existing?.id ?? ++sequence,
      role: 'user',
      text,
      image: proposedImage,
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
        const bound = await chatOwner();
        if (awaitingOwner.current === controller) awaitingOwner.current = null;
        if (controller.signal.aborted || generation.current !== revision || session.blockedReason() ||
            originalOwner && !sameOwner(originalOwner, bound) ||
            owner.current && !sameOwner(owner.current, bound)) throw new Error('Đã dừng');
        owner.current = bound;
        if (!originalOwner) void refreshHistory(bound, revision);
        const thread = current.current;
        const proof = user.image?.access;
        if (user.image && (!proof || !cameraOwnerMatches(bound, proof.owner) || !(await confirmCamera(proof, controller.signal)))) throw cameraDenied();
        const live = () => active.current === controller && !controller.signal.aborted && isCurrent(bound, revision) && (!user.image || cameraCurrent(proof, controller.signal));
        const history = thread.id === previous.id ? context(prior, 10) : [];
        const done = await sendTurn(
          bound,
          {
            sessionId: thread.id,
            userText: text,
            history,
            summary: thread.summary,
            imageBase64: user.image?.base64,
            uiAction: user.uiAction,
            ...(calling ? { mode: 'call' as const } : {}),
          },
          event => {
            if (!live()) return;
            setPhase('replying');
            if (event.type === 'token') {
              // Image-derived text is held until the final current-owner server ACK.
              if (user.image) return;
              tokens += event.text;
              frame ??= requestAnimationFrame(() => {
                const chunk = tokens;
                tokens = '';
                frame = undefined;
                if (!live()) return;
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
          proof,
        );
        if (user.image && (!proof || !(await confirmCamera(proof, controller.signal)))) throw cameraDenied();
        const after = await session.info();
        if (!live() || !sameOwner(after, bound)) throw new Error('Đã dừng');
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
        listeners.current.onTurnDone?.(done);
        if (calling) return;
        // Ghi chỉ cặp user/tutor vừa được done thật xác nhận; media ở RAM không qua kho.
        try {
          const persisted = await appendRealChatTurn(bound.userId, {
            id: completed.id, turnsSince: completed.turnsSince, mock: done.mock,
            user: { ...user, correction }, tutor: { id: tutor.id, role: 'tutor', text: done.reply, blocks },
          }, () => isCurrent(bound, revision) && current.current.id === completed.id);
          if (persisted) await refreshHistory(bound, revision);
        } catch {
          if (isCurrent(bound, revision)) setHistoryStatus('error');
        }
        if (live() && completed.turnsSince >= 10 && !summaryRequest.current) {
          const task = new AbortController();
          summaryRequest.current = task;
          void summarize(
            bound,
            {
              sessionId: completed.id,
              history: context(completed.messages, 20),
              previousSummary: completed.summary,
              explanationLanguage: getUiLanguage(),
            },
            task.signal,
          )
            .then(({ summary }) => {
              const still = () => !task.signal.aborted && isCurrent(bound, revision) && current.current.id === completed.id;
              if (still()) {
                const turnsSince = Math.max(0, current.current.turnsSince - completed.turnsSince);
                publish({ ...current.current, summary, turnsSince });
                void saveChatSummary(bound.userId, completed.id, summary, turnsSince, still)
                  .then(() => refreshHistory(bound, revision)).catch(() => {
                    if (still()) setHistoryStatus('error');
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
        if (error instanceof GatewayRequestError && error.code === 'camera_consent_required' && user.image) rejectCamera(user.image.access);
        if (frame !== undefined) cancelAnimationFrame(frame);
        if (generation.current !== revision || active.current !== controller) return;
        const discarded = !!user.image && !cameraCurrent(user.image.access);
        const failure = discarded ? { ...chatFailure(error), retry: false } : controller.signal.aborted
          ? { text: '', retry: true }
          : chatFailure(error);
        updateMessages(list =>
          list
            .filter(message => message.id !== tutor.id)
            .map(message =>
              message.id === user.id ? { ...user, failure, ...(discarded ? { image: undefined, imageDiscarded:true } : {}) } : message,
            ),
        );
        if (!controller.signal.aborted || discarded) {
          listeners.current.onTurnFailed?.({
            text: failure.text,
            quota: error instanceof GatewayRequestError && error.code === 'quota_exceeded',
          });
        }
      } finally {
        if (awaitingOwner.current === controller) awaitingOwner.current = null;
        if (activeImage.current === controller) activeImage.current = null;
        if (active.current === controller) {
          active.current = null;
          if (mounted.current && generation.current === revision) setPhase(undefined);
        }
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
    scopeVersion,
    historyStatus,
    rows,
    refreshHistory: () => refreshHistory(renderedOwner, renderedRevision),
    open: (thread: HistoryThread) => {
      const row = rows.find(item => item.id === thread.id && !item.scenarioId);
      if (row && renderedOwner && isCurrent(renderedOwner, renderedRevision)) {
        switchConversation({ id: row.id, summary: row.summary, turnsSince: row.turnsSince, messages: row.messages });
      }
    },
    newChat: () => { if (generation.current === renderedRevision) switchConversation(newConversation()); },
    removeHistory: async (id?: string) => {
      const expected = renderedOwner;
      const revision = renderedRevision;
      if (!expected || active.current || !isCurrent(expected, revision)) return;
      try {
        summaryRequest.current?.abort();
        summaryRequest.current = null;
        const removed = await deleteChatHistory(expected.userId, () => isCurrent(expected, revision), id);
        if (!removed || !isCurrent(expected, revision)) return;
        if (id === undefined || id === current.current.id) switchConversation(newConversation());
        await refreshHistory(expected, revision);
      } catch {
        if (isCurrent(expected, revision)) setHistoryStatus('error');
      }
    },
  };
}
