import type { RequestTokenProvider } from '@vietlearning/api-client';
import type { ChatHistoryItem } from '@vietlearning/contracts/api';

/** Viết lại bản tóm tắt cuộc trò chuyện. Lỗi ném lên để nơi gọi giữ tóm tắt cũ (không chặn lượt người dùng). */
export async function summarizeConversation(req: { sessionId: string; previousSummary?: string; history: ChatHistoryItem[]; explanationLanguage: 'vi' | 'en' }, signal?: AbortSignal, getToken?: RequestTokenProvider): Promise<string> {
  const [{ request }, { ChatSummarizeResponseSchema }] = await Promise.all([
    import('@vietlearning/api-client'), import('@vietlearning/contracts/api/chat')
  ]);
  return (await request('/v1/chat/summarize', { body: req, schema: ChatSummarizeResponseSchema, signal, getToken })).summary;
}
