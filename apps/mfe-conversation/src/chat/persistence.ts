import type { AgentUIBlock, UiAction } from '@vietlearning/contracts/api';

type MessageDraft = {
  role: 'user' | 'tutor';
  kind: 'text' | 'voice' | 'image';
  text: string;
  status: 'sent' | 'failed';
  blocks?: AgentUIBlock[];
  uiAction?: UiAction;
};

/** API kho lịch sử theo một cuộc, được màn ChatScreen nối với IndexedDB. */
export interface ChatHistoryWriter {
  appendMessage(m: MessageDraft): Promise<{ id: string } | void>;
  promoteFailedUser(id: string): Promise<boolean>;
  setSummary(summary: string): Promise<unknown>;
}

/** Hook dùng chung chỉ biết giao diện lưu; nhập vai/gọi thoại không cần nạp adapter lịch sử. */
export interface ChatPersistence {
  archiveFailedText(id: string, kind: MessageDraft['kind'], text: string, uiAction?: UiAction): Promise<void>;
  appendTurn(id: string, kind: MessageDraft['kind'], text: string, reply: string, uiAction?: UiAction, blocks?: AgentUIBlock[]): Promise<void>;
  setSummary(summary: string): Promise<unknown>;
}

type InitialMessage = { id: string; role: 'user' | 'tutor'; status?: 'sent' | 'failed' };

/** Riêng màn chat có kho lưu bền: giữ ID failed để gửi lại thật không thêm bản sao. */
export function createChatPersistence(writer: ChatHistoryWriter, initialMessages: readonly InitialMessage[] = []): ChatPersistence {
  const saved = new Map<string, Promise<string | undefined>>(initialMessages
    .filter((m) => m.role === 'user' && m.status === 'failed').map((m) => [m.id, Promise.resolve(m.id)] as const));
  return {
    async archiveFailedText(id, kind, text, uiAction) {
      // Chỉ giữ chữ người học tự nhập, không lưu bản chép giọng/ảnh hay câu do thẻ AI sinh.
      if (kind !== 'text' || uiAction || saved.has(id)) return;
      const pending = writer.appendMessage({ role: 'user', kind: 'text', text, status: 'failed' })
        .then((row) => row ? row.id : undefined).catch(() => undefined);
      saved.set(id, pending);
      if (!(await pending) && saved.get(id) === pending) saved.delete(id);
    },
    async appendTurn(id, kind, text, reply, uiAction, blocks) {
      const failedId = await saved.get(id);
      if (!failedId || !(await writer.promoteFailedUser(failedId))) {
        await writer.appendMessage({ role: 'user', kind, text, status: 'sent', uiAction });
      }
      saved.delete(id);
      await writer.appendMessage({ role: 'tutor', kind: 'text', text: reply.slice(0, 500), status: 'sent', blocks: blocks?.filter((b) => b.type === 'quiz_choice') });
    },
    setSummary: writer.setSummary
  };
}

type HistoryModule = typeof import('@vietlearning/state/chat-history');
type BoundStore = ReturnType<HistoryModule['forOwner']>;

/** Read only the conversation owned by this live, explicitly scoped store. */
export async function readOwnedHistory(store: BoundStore, id: string, limit: number) {
  const conversation = (await store.listConversations()).find(c => c.id === id);
  if (!conversation) return undefined;
  const saved = await store.recentMessages(conversation.id, limit);
  return {
    conversationId: conversation.id,
    scenarioId: conversation.scenarioId,
    summary: conversation.summary,
    turnsSince: conversation.userTurnsSinceSummary,
    messages: saved.map(m => ({ id: m.id, role: m.role, kind: m.kind, text: m.text, status: m.status, uiAction: m.uiAction, blocks: m.blocks }))
  };
}

export function bindHistoryPersistence(store: BoundStore, scenarioId: string | undefined, initialMessages: readonly InitialMessage[],
  currentId: () => string | undefined, setId: (id: string) => void, live: () => boolean): ChatPersistence {
  let creating: Promise<string> | undefined;
  const ensure = async () => {
    if (!live()) throw new Error('chat_owner_changed');
    const id = currentId();
    if (id) return id;
    return (creating ??= store.createConversation({ scenarioId })
      .then(c => { if (!live()) throw new Error('chat_owner_changed'); setId(c.id); return c.id; })
      .finally(() => { creating = undefined; }));
  };
  return createChatPersistence({
    appendMessage: async m => store.appendMessage({ ...m, conversationId: await ensure() }),
    promoteFailedUser: async id => store.promoteFailedUser(await ensure(), id),
    setSummary: async summary => store.setSummary(await ensure(), summary)
  }, initialMessages);
}
