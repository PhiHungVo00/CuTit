/**
 * Kho lịch sử chat của Cu Tít — IndexedDB, CHỈ CHỮ, lưu trên máy, không đồng bộ lên server.
 * Dùng thư viện `idb` (Jake Archibald, giấy phép ISC, ~1 KB) bọc IndexedDB: https://github.com/jakearchibald/idb
 * Subpath riêng `@vietlearning/state/chat-history` — KHÔNG re-export từ index.ts; import lười để bundle đầu không tăng.
 */
import type { AgentUIBlock, UiAction } from '@vietlearning/contracts/api';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export { AI_PROVIDERS_VERSION } from '../consentVersions.js';
export const MAX_CONVERSATIONS = 500;
const TITLE_LEN = 40;

export interface ChatConversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  scenarioId?: string;
  summary?: string;
  userTurnsSinceSummary: number;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'tutor';
  kind: 'text' | 'voice' | 'image';
  /** bản chép lời hoặc chú thích ảnh — không bao giờ lưu ảnh/âm thanh */
  text: string;
  at: string;
  status: 'sent' | 'failed';
  /** thẻ bấm được của tin Cu Tít và lựa chọn của người học; vắng ở bản ghi cũ (không cần nâng phiên bản DB) */
  blocks?: AgentUIBlock[];
  uiAction?: UiAction;
}

interface ChatDB extends DBSchema {
  conversations: { key: string; value: ChatConversation; indexes: { byUpdated: string } };
  messages: { key: string; value: ChatMessage; indexes: { byConv: [string, string] } };
}

const databases = new Map<string, Promise<IDBPDatabase<ChatDB>>>();
function ownerDatabase(ownerId: string): Promise<IDBPDatabase<ChatDB>> {
  // The previous global database has no reliable owner metadata. Leave its
  // original bytes untouched; never open, tag, migrate or delete it here.
  const name = 'becutit.chat.owner.v1:' + encodeURIComponent(ownerId);
  let pending = databases.get(name);
  if (!pending) {
    pending = openDB<ChatDB>(name, 1, {
      upgrade(d) {
        d.createObjectStore('conversations', { keyPath: 'id' }).createIndex('byUpdated', 'updatedAt');
        d.createObjectStore('messages', { keyPath: 'id' }).createIndex('byConv', ['conversationId', 'id']);
      }
    });
    databases.set(name, pending);
    void pending.catch(() => databases.delete(name));
  }
  return pending;
}


// id tăng dần theo thời gian (sắp xếp được theo chuỗi) + bộ đếm để không trùng trong cùng mili giây
let seq = 0;
const newId = (prefix: string): string => `${prefix}${Date.now().toString(36).padStart(9, '0')}${(seq++ % 1679616).toString(36).padStart(4, '0')}${Math.random().toString(36).slice(2, 6)}`;

/** This API is created only for an observed, current session. The unowned
 * historical database is deliberately preserved and never claimed here. */
export function forOwner(ownerId: string, active: () => boolean, signal?: AbortSignal) {
  if (!ownerId || ownerId.length > 128) throw new Error('chat_owner_required');
  const protectedTransactions = new Set<{ abort(): void; done: Promise<unknown> }>();
  const cancel = () => { for (const tx of protectedTransactions) { try { tx.abort(); } catch { /* already complete */ } } };
  const check = () => {
    if (signal?.aborted || !active()) { cancel(); throw new Error('chat_owner_changed'); }
  };
  const db = async () => { check(); const d = await ownerDatabase(ownerId); check(); return d; };
  const protect = (tx: { abort(): void; done: Promise<unknown> }) => {
    protectedTransactions.add(tx);
    const abort = () => { try { tx.abort(); } catch { /* already complete */ } };
    signal?.addEventListener('abort', abort, { once: true });
    const cleanup = () => { protectedTransactions.delete(tx); signal?.removeEventListener('abort', abort); };
    void tx.done.then(cleanup, cleanup);
    check();
  };

  async function listConversations(): Promise<ChatConversation[]> {
    const d = await db();
    check();
    const out: ChatConversation[] = [];
    let cur = await d.transaction('conversations').store.index('byUpdated').openCursor(null, 'prev');
    while (cur) {
      check();
      out.push(cur.value);
      cur = await cur.continue();
    }
    check();
    return out;
  }

  async function createConversation(p: { scenarioId?: string }): Promise<ChatConversation> {
    const d = await db();
    check();
    const now = new Date().toISOString();
    const c: ChatConversation = { id: newId('c'), title: '', createdAt: now, updatedAt: now, userTurnsSinceSummary: 0, ...(p.scenarioId ? { scenarioId: p.scenarioId } : {}) };
    const tx = d.transaction(['conversations', 'messages'], 'readwrite');
    protect(tx);
    check();
    await tx.objectStore('conversations').put(c);
    // quá trần ⇒ xóa các cuộc cũ nhất (cùng tin của chúng)
    let extra = (await tx.objectStore('conversations').count()) - MAX_CONVERSATIONS;
    let cur = await tx.objectStore('conversations').index('byUpdated').openCursor();
    while (cur && extra > 0) {
      check();
      await deleteMessagesOf(tx.objectStore('messages'), cur.value.id);
      check();
      await cur.delete();
      extra--;
      cur = await cur.continue();
    }
    check();
    await tx.done;
    check();
    return c;
  }

  async function deleteMessagesOf(store: { index(n: 'byConv'): { openCursor(r: IDBKeyRange): Promise<{ delete(): Promise<void>; continue(): Promise<unknown> } | null> } }, id: string): Promise<void> {
    let cur = await store.index('byConv').openCursor(IDBKeyRange.bound([id, ''], [id, '￿']));
    while (cur) {
      check();
      await cur.delete();
      cur = (await cur.continue()) as typeof cur;
    }
  }

  async function appendMessage(m: Omit<ChatMessage, 'id' | 'at'>): Promise<ChatMessage> {
    const d = await db();
    check();
    const msg: ChatMessage = { ...m, id: newId('m'), at: new Date().toISOString() };
    const tx = d.transaction(['conversations', 'messages'], 'readwrite');
    protect(tx);
    const convs = tx.objectStore('conversations');
    const c = await convs.get(m.conversationId);
    check();
    if (!c) {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw new Error('conversation_not_found');
    }
    await tx.objectStore('messages').put(msg);
    const isUser = m.role === 'user';
    check();
    await convs.put({
      ...c,
      updatedAt: msg.at,
      title: !c.title && isUser ? m.text.slice(0, TITLE_LEN) : c.title,
      userTurnsSinceSummary: c.userTurnsSinceSummary + (isUser && m.status === 'sent' ? 1 : 0)
    });
    check();
    await tx.done;
    check();
    return msg;
  }

  /** Chỉ sau khi lượt gửi lại nhận AI thật: giữ nguyên tin người học, không thêm bản sao vào lịch sử.
   * Cả trạng thái tin và bộ đếm tóm tắt đổi cùng giao dịch; từ chối tin của cuộc khác hoặc tin gia sư.
   */
  async function promoteFailedUser(conversationId: string, id: string): Promise<boolean> {
    const d = await db();
    check();
    const tx = d.transaction(['conversations', 'messages'], 'readwrite');
    protect(tx);
    const convs = tx.objectStore('conversations');
    const msgs = tx.objectStore('messages');
    const [c, m] = await Promise.all([convs.get(conversationId), msgs.get(id)]);
    check();
    if (!c || !m || m.conversationId !== conversationId || m.role !== 'user') {
      check();
      await tx.done;
      check();
      return false;
    }
    if (m.status === 'sent') {
      check();
      await tx.done;
      check();
      return true;
    }
    await msgs.put({ ...m, status: 'sent' });
    check();
    await convs.put({ ...c, updatedAt: new Date().toISOString(), userTurnsSinceSummary: c.userTurnsSinceSummary + 1 });
    check();
    await tx.done;
    check();
    return true;
  }

  /** N tin cuối của cuộc, theo thứ tự thời gian (cũ → mới) */
  async function recentMessages(conversationId: string, limit: number): Promise<ChatMessage[]> {
    const d = await db();
    check();
    const out: ChatMessage[] = [];
    let cur = await d.transaction('messages').store.index('byConv').openCursor(IDBKeyRange.bound([conversationId, ''], [conversationId, '￿']), 'prev');
    while (cur && out.length < limit) {
      check();
      out.push(cur.value);
      cur = await cur.continue();
    }
    check();
    return out.reverse();
  }

  async function patch(id: string, f: (c: ChatConversation) => ChatConversation): Promise<void> {
    const d = await db();
    check();
    const tx = d.transaction('conversations', 'readwrite');
    protect(tx);
    const c = await tx.store.get(id);
    check();
    if (c) await tx.store.put(f(c));
    check();
    await tx.done;
    check();
  }

  const renameConversation = (id: string, title: string): Promise<void> => patch(id, (c) => ({ ...c, title: title.trim().slice(0, 80) }));

  const setSummary = (id: string, summary: string): Promise<void> => patch(id, (c) => ({ ...c, summary, userTurnsSinceSummary: 0 }));

  async function deleteConversation(id: string): Promise<void> {
    const d = await db();
    check();
    const tx = d.transaction(['conversations', 'messages'], 'readwrite');
    protect(tx);
    await deleteMessagesOf(tx.objectStore('messages'), id);
    check();
    await tx.objectStore('conversations').delete(id);
    check();
    await tx.done;
    check();
  }

  /** Explicit deletion is only for this known owner. */
  async function deleteAll(): Promise<void> {
    const d = await db();
    check();
    const tx = d.transaction(['conversations', 'messages'], 'readwrite');
    protect(tx);
    check();
    await Promise.all([tx.objectStore('conversations').clear(), tx.objectStore('messages').clear(), tx.done]);
  }
  return { listConversations, createConversation, appendMessage, promoteFailedUser, recentMessages, renameConversation, setSummary, deleteConversation, deleteAll };
}
