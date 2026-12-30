import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ChatCorrectionSchema,
  UiActionSchema,
  type AgentUIBlock,
  type ChatCorrection,
  type UiAction,
} from '@vietlearning/contracts/api/chat';
import { sanitizeAgentBlocks } from '../../../../packages/ui/src/agent-blocks/sanitize';

/** Lịch sử chữ trên máy; khóa riêng theo người dùng, không đồng bộ, không lưu media/token. */
const prefix = 'cutit_rn_chat_history_v1:';
export const MAX_CHAT_CONVERSATIONS = 500;
const MAX_MESSAGES = 100;
const MAX_CHARS = 384_000;
type Active = () => boolean;

export type HistoryMessage = {
  id: number;
  role: 'user' | 'tutor';
  text: string;
  status?: 'sent' | 'failed';
  correction?: ChatCorrection;
  blocks?: AgentUIBlock[];
  uiAction?: UiAction;
};
export type HistoryThread = {
  id: string;
  title: string;
  updatedAt: string;
  scenarioId?: string;
  summary?: string;
  turnsSince: number;
  messages: HistoryMessage[];
};
type Input = HistoryMessage & { pending?: boolean; failure?: unknown; error?: unknown; mock?: boolean };

const key = (owner: string) => prefix + encodeURIComponent(owner);
let queue: Promise<unknown> = Promise.resolve();
const resetGenerations = new Map<string, number>();
const resetGeneration = (owner: string) => resetGenerations.get(owner) ?? 0;
function serialize<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.catch(() => undefined).then(work);
  queue = next.catch(() => undefined);
  return next;
}

function cleanMessage(value: unknown, allowFailedUser = false): HistoryMessage | undefined {
  if (!value || typeof value !== 'object') return;
  const m = value as Input;
  const isFailedUser = allowFailedUser && m.role === 'user' && m.status === 'failed';
  if (!Number.isSafeInteger(m.id) || m.id < 1 || (m.role !== 'user' && m.role !== 'tutor') ||
      typeof m.text !== 'string' || !m.text.trim() || m.pending ||
      (!isFailedUser && (m.failure || m.error)) ||
      (m.mock !== undefined && m.mock !== false)) return;
  const correction = ChatCorrectionSchema.safeParse(m.correction);
  const action = UiActionSchema.safeParse(m.uiAction);
  const blocks = m.role === 'tutor' && Array.isArray(m.blocks) ? sanitizeAgentBlocks(m.blocks).map(block => {
    if (block.type === 'quick_replies' || block.type === 'quiz_choice') return block;
    // Legacy payload cho phép nhiều key; chỉ giữ trường chữ thực tế UI dùng.
    const field = block.type === 'culture_pill' ? 'tip' : 'note';
    const text = block.payload[field];
    return { ...block, payload: typeof text === 'string' ? { [field]: text } : {} };
  }) : [];
  return {
    id: m.id,
    role: m.role,
    text: m.text.slice(0, 8000),
    ...(isFailedUser ? { status: 'failed' as const } : {}),
    ...(correction.success && m.role === 'user' ? { correction: correction.data } : {}),
    ...(action.success && m.role === 'user' ? { uiAction: action.data } : {}),
    ...(blocks.length ? { blocks } : {}),
  };
}
function cleanThread(value: unknown): HistoryThread | undefined {
  if (!value || typeof value !== 'object') return;
  const row = value as HistoryThread;
  if (typeof row.id !== 'string' || !row.id || row.id.length > 100 ||
      typeof row.updatedAt !== 'string' || !Number.isFinite(Date.parse(row.updatedAt)) ||
      !Array.isArray(row.messages)) return;
  const messages: HistoryMessage[] = [];
  for (let i = 0; i < row.messages.length; ) {
    const first = cleanMessage(row.messages[i], true);
    if (first?.role === 'user' && first.status === 'failed') {
      messages.push(first);
      i += 1;
      continue;
    }
    const second = i + 1 < row.messages.length ? cleanMessage(row.messages[i + 1]) : undefined;
    if (first?.role === 'user' && second?.role === 'tutor' && first.id !== second.id) {
      messages.push(first, second);
      i += 2;
    } else {
      i += 1;
    }
  }
  if (!messages.length) return;
  return {
    id: row.id, title: typeof row.title === 'string' ? row.title.slice(0, 80) : messages[0].text.slice(0, 40),
    updatedAt: row.updatedAt, messages: messages.slice(-MAX_MESSAGES),
    ...(typeof row.scenarioId === 'string' && row.scenarioId.length <= 80 ? { scenarioId: row.scenarioId } : {}),
    ...(typeof row.summary === 'string' ? { summary: row.summary.slice(0, 4000) } : {}),
    turnsSince: Number.isSafeInteger(row.turnsSince) && row.turnsSince >= 0 ? row.turnsSince : 0,
  };
}
async function read(owner: string): Promise<HistoryThread[]> {
  const raw = await AsyncStorage.getItem(key(owner));
  if (raw === null) return [];
  const data: unknown = JSON.parse(raw);
  if (!Array.isArray(data)) throw new Error('Invalid chat history');
  return data.map(cleanThread).filter((r): r is HistoryThread => !!r)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, MAX_CHAT_CONVERSATIONS);
}
async function write(owner: string, rows: HistoryThread[]) {
  const bounded = rows.slice(0, MAX_CHAT_CONVERSATIONS);
  while (bounded.length > 1 && JSON.stringify(bounded).length > MAX_CHARS) bounded.pop();
  // A long newest thread also retains only whole completed turns.
  while (bounded.length === 1 && bounded[0].messages.length > 2 && JSON.stringify(bounded).length > MAX_CHARS)
    bounded[0] = { ...bounded[0], messages: bounded[0].messages.slice(2) };
  if (JSON.stringify(bounded).length > MAX_CHARS) throw new Error('Chat history too large');
  if (!bounded.length) await AsyncStorage.removeItem(key(owner));
  else await AsyncStorage.setItem(key(owner), JSON.stringify(bounded));
}
export function listChatHistory(owner: string, active: Active): Promise<HistoryThread[]> {
  const revision = resetGeneration(owner);
  return serialize(async () => {
    if (!active() || revision !== resetGeneration(owner)) return [];
    const rows = await read(owner);
    return active() && revision === resetGeneration(owner) ? rows : [];
  });
}
/** Chỉ gọi sau done thật; ghi nguyên một cặp lượt, không ghi dở dang hoặc kết quả giả. */
export function appendRealChatTurn(owner: string, input: {
  id: string; scenarioId?: string; turnsSince: number; user: Input; tutor: Input; mock: boolean;
}, active: Active): Promise<boolean> {
  const revision = resetGeneration(owner);
  return serialize(async () => {
    const live = () => revision === resetGeneration(owner) && active();
    const user = cleanMessage(input.user);
    const tutor = cleanMessage(input.tutor);
    if (!live() || input.mock !== false || user?.role !== 'user' || tutor?.role !== 'tutor' || user.id === tutor.id) return false;
    const rows = await read(owner);
    if (!live()) return false;
    const before = rows.find(r => r.id === input.id);
    if (before?.scenarioId !== undefined && before.scenarioId !== input.scenarioId) return false;
    const existing = before?.messages ?? [];
    // Nâng cấp tin chữ lỗi cũ cùng id thành lượt hoàn tất; không ghi trùng lượt đã hoàn tất.
    if (existing.some(m => (m.id === user.id && m.status !== 'failed') || m.id === tutor.id)) return false;
    const base = existing.filter(m => !(m.id === user.id && m.status === 'failed'));
    const next = cleanThread({
      id: input.id, scenarioId: input.scenarioId, title: before?.title ?? user.text.slice(0, 40),
      updatedAt: new Date().toISOString(), turnsSince: input.turnsSince,
      summary: before?.summary, messages: [...base, user, tutor],
    });
    if (!next || !live()) return false;
    await write(owner, [next, ...rows.filter(r => r.id !== next.id)]);
    return live();
  });
}
/** Lưu tin chữ người học gửi lỗi (không lưu ảnh/media/token) để có thể gửi lại sau khi mở lại app. */
export function archiveFailedChatText(owner: string, input: {
  id: string; scenarioId?: string; turnsSince: number; user: Pick<HistoryMessage, 'id' | 'text' | 'uiAction'>;
}, active: Active): Promise<boolean> {
  const revision = resetGeneration(owner);
  return serialize(async () => {
    const live = () => revision === resetGeneration(owner) && active();
    const user = cleanMessage({ ...input.user, role: 'user', status: 'failed' }, true);
    if (!live() || !user) return false;
    const rows = await read(owner);
    if (!live()) return false;
    const before = rows.find(r => r.id === input.id);
    if (before?.scenarioId !== undefined && before.scenarioId !== input.scenarioId) return false;
    const existing = before?.messages ?? [];
    if (existing.some(m => m.id === user.id && m.status !== 'failed')) return false;
    const base = existing.filter(m => m.id !== user.id);
    const next = cleanThread({
      id: input.id, scenarioId: input.scenarioId, title: before?.title ?? user.text.slice(0, 40),
      updatedAt: new Date().toISOString(), turnsSince: input.turnsSince,
      summary: before?.summary, messages: [...base, user],
    });
    if (!next || !live()) return false;
    await write(owner, [next, ...rows.filter(r => r.id !== next.id)]);
    return live();
  });
}
export function saveChatSummary(owner: string, id: string, summary: string, turnsSince: number, active: Active): Promise<void> {
  const revision = resetGeneration(owner);
  return serialize(async () => {
    const live = () => revision === resetGeneration(owner) && active();
    if (!live()) return;
    const rows = await read(owner);
    if (!live() || !rows.some(r => r.id === id)) return;
    await write(owner, rows.map(r => r.id === id ? { ...r, summary: summary.slice(0, 4000), turnsSince } : r));
  });
}
export function deleteChatHistory(owner: string, active: Active, id?: string): Promise<boolean> {
  const revision = resetGeneration(owner);
  return serialize(async () => {
    const live = () => revision === resetGeneration(owner) && active();
    if (!live()) return false;
    if (id === undefined) await AsyncStorage.removeItem(key(owner));
    else {
      const rows = await read(owner);
      if (!live()) return false;
      await write(owner, rows.filter(r => r.id !== id));
    }
    return live();
  });
}
/**
 * Chỉ xóa khóa của chủ phiên đã được xác nhận bởi luồng logout/xóa tài khoản.
 * Marker cũ không có ID: không dò hay xóa lịch sử của người dùng khác.
 */
export function clearLocalChatHistory(owner?: string): Promise<void> {
  if (!owner) return Promise.resolve();
  resetGenerations.set(owner, resetGeneration(owner) + 1);
  return serialize(() => AsyncStorage.removeItem(key(owner)));
}
