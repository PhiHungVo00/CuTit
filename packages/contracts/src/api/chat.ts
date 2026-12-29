import { z } from 'zod';
import { IsoDateTimeSchema, UrlSchema, UuidSchema } from './wire-formats.js';

export const LegacyAgentUIBlockType = z.enum([
  'pitch_visualizer',
  'honorific_card',
  'adaptive_drill',
  'culture_pill',
  'dialect_switch'
]);

export const InteractiveBlockType = z.enum(['quick_replies', 'quiz_choice']);
export const AgentUIBlockType = z.enum([...LegacyAgentUIBlockType.options, ...InteractiveBlockType.options]);

export type LegacyAgentUIBlockType = z.infer<typeof LegacyAgentUIBlockType>;
export type InteractiveBlockType = z.infer<typeof InteractiveBlockType>;
export type AgentUIBlockType = z.infer<typeof AgentUIBlockType>;

const QuizOptionsSchema = z.array(z.string().trim().min(1).max(40)).min(2).max(4).refine(
  (options) => new Set(options.map((option) => option.normalize('NFC'))).size === options.length,
  { message: 'Các lựa chọn không được trùng nhau' }
);

export const QuickRepliesPayloadSchema = z.object({
  replies: z.array(z.string().trim().min(1).max(60)).min(2).max(3).refine(
    (replies) => new Set(replies.map((reply) => reply.normalize('NFC').toLowerCase())).size === replies.length,
    { message: 'Các câu trả lời nhanh không được trùng nhau' }
  )
}).strict();

const quizFields = {
  prompt: z.string().min(1).max(120),
  options: QuizOptionsSchema,
  answerIndex: z.number().int().min(0)
};

const answerIndexInRange = (quiz: { answerIndex: number; options: string[] }) => quiz.answerIndex < quiz.options.length;
const answerIndexIssue = { path: ['answerIndex'], message: 'Đáp án nằm ngoài danh sách lựa chọn' };

export const QuizChoicePayloadSchema = z.object({
  ...quizFields,
  reason: z.string().min(1).max(160)
}).strict().refine(answerIndexInRange, answerIndexIssue);

const blockFields = { id: z.string(), title: z.string() };

const LegacyAgentUIBlockSchema = z.object({
  id: z.string(),
  type: LegacyAgentUIBlockType,
  title: z.string(),
  payload: z.record(z.string(), z.any())
});

const InteractiveBlockSchema = z.discriminatedUnion('type', [
  z.object({ ...blockFields, type: z.literal('quick_replies'), payload: QuickRepliesPayloadSchema }),
  z.object({ ...blockFields, type: z.literal('quiz_choice'), payload: QuizChoicePayloadSchema })
]);

export const AgentUIBlockSchema = z.union([LegacyAgentUIBlockSchema, InteractiveBlockSchema]);

const actionFields = { blockId: z.string().min(1).max(64), action: z.literal('answer') };

export const UiActionSchema = z.discriminatedUnion('blockType', [
  z.object({ ...actionFields, blockType: z.literal('quick_replies') }).strict(),
  z.object({
    ...actionFields,
    blockType: z.literal('quiz_choice'),
    ...quizFields,
    chosenIndex: z.number().int().min(0)
  }).strict()
]).superRefine((action, ctx) => {
  if (action.blockType !== 'quiz_choice') return;
  if (!answerIndexInRange(action)) ctx.addIssue({ code: 'custom', ...answerIndexIssue });
  if (action.chosenIndex >= action.options.length) {
    ctx.addIssue({ code: 'custom', path: ['chosenIndex'], message: 'Câu đã chọn nằm ngoài danh sách lựa chọn' });
  }
});

/** Một lượt cũ gửi kèm để LLM có ngữ cảnh (client giữ tối đa 10 lượt gần nhất) */
export const ChatHistoryItemSchema = z.object({
  role: z.enum(['user', 'tutor']),
  text: z.string().max(500)
});

export const VoiceTurnRequestSchema = z
  .object({
    sessionId: UuidSchema,
    /** @deprecated Gửi âm thanh qua multipart ở /speech/transcribe rồi dùng userText; base64 tốn thêm ~33% dữ liệu */
    userAudioBase64: z.string().optional(),
    userText: z.string().trim().min(1).max(500).optional(),
    targetDialect: z.enum(['north', 'central', 'south']).default('north'),
    learnerLevel: z.number().int().min(1).max(6).default(1),
    /** M7: id kịch bản nhập vai (vd. "sc3"); bỏ trống = trò chuyện tự do (M1) */
    scenarioId: z.string().max(32).optional(),
    /** M12: mức sửa lỗi và nhân vật gia sư */
    correctionLevel: z.enum(['gentle', 'strict', 'off']).default('gentle'),
    persona: z.string().max(32).default('be_cu_tit'),
    history: z.array(ChatHistoryItemSchema).max(10).default([]),
    /** Bản tóm tắt cuộc trò chuyện (≤ 600 ký tự) do /chat/summarize viết; thay cho phần lịch sử cũ hơn 10 lượt */
    summary: z.string().trim().max(600).optional(),
    /** Ảnh JPEG/PNG base64 (≤ 150 KB sau base64 theo luật client; trần 200 KB) — lượt có ảnh đi VISION_CHAIN, trừ thêm 1 `visionImages` */
    imageBase64: z.string().max(204800).optional(),
    /** Ngôn ngữ giao diện của người học: lời giải thích lỗi viết bằng ngôn ngữ này (câu mẫu vẫn là tiếng Việt) */
    explanationLanguage: z.enum(['vi', 'en']).default('vi'),
    /** GĐ3: 'call' = gọi thoại — userText là bản chép lời giọng nói, gia sư trả lời văn nói ngắn */
    mode: z.enum(['chat', 'call']).default('chat'),
    supportedBlocks: z.array(z.string().max(32)).max(16).transform((blocks) =>
      [...new Set(blocks.filter((block): block is AgentUIBlockType => AgentUIBlockType.safeParse(block).success))]
    ).optional(),
    uiAction: UiActionSchema.optional()
  })
  .refine((b) => b.userText || b.userAudioBase64, { message: 'Cần userText hoặc userAudioBase64' });

/** POST /chat/summarize: viết lại bản tóm tắt cuộc trò chuyện (không trừ lượt người dùng, tính vào trần chung) */
// Gateway kiểm tra request, client chỉ dùng kiểu. Rollup có thể bỏ cả khối dựng schema.
export const ChatSummarizeRequestSchema = /* @__PURE__ */ (() =>
  z.object({
    sessionId: UuidSchema,
    previousSummary: z.string().trim().max(600).optional(),
    history: z.array(ChatHistoryItemSchema).min(1).max(20),
    explanationLanguage: z.enum(['vi', 'en']).default('vi')
  })
)();
export const ChatSummarizeResponseSchema = z.object({
  summary: z.string().trim().min(1).max(600),
  remaining: z.lazy(() => RemainingSchema).optional()
});

/** Một lỗi đã sửa trong lượt (để tổng kết cuối buổi nhập vai) */
export const ChatCorrectionSchema = z.object({
  original: z.string().max(500),
  corrected: z.string().max(500),
  explanation: z.string().max(500)
});

/** GĐ3: từ mới xuất hiện trong câu trả lời (để tổng kết + thêm vào ôn tập) */
export const NewWordSchema = z.object({
  vi: z.string().min(1).max(40),
  en: z.string().min(1).max(80)
});

/**
 * Sự kiện SSE của POST /chat/turn (Accept: text/event-stream). Thứ tự: transcript → token* → correction? → blocks? → done.
 * Lỗi giữa luồng: sự kiện error rồi đóng luồng. Mỗi sự kiện được Gateway kiểm tra bằng schema này trước khi gửi.
 */
export const ChatEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('transcript'), text: z.string() }),
  z.object({ type: z.literal('token'), text: z.string() }),
  z.object({ type: z.literal('correction'), correction: ChatCorrectionSchema }),
  z.object({ type: z.literal('blocks'), blocks: z.array(AgentUIBlockSchema).max(4) }),
  z.object({
    type: z.literal('done'),
    turnId: UuidSchema,
    reply: z.string(),
    audioUrl: UrlSchema.optional(),
    /** M7: chỉ số nhiệm vụ của kịch bản đã hoàn thành (tính đến lượt này, do Gateway/LLM chấm) */
    completedTasks: z.array(z.number().int().min(0).max(9)).default([]),
    /** true nếu câu trả lời do bộ giả lập sinh (chưa nối LLM thật) */
    mock: z.boolean().default(false),
    /** GĐ3: từ mới trong câu trả lời (Gateway đã lọc: phải có trong reply, có nghĩa) */
    newWords: z.array(NewWordSchema).max(5).default([]),
    /** GĐ3: số lượt hội thoại AI còn lại hôm nay (theo ngày giờ Việt Nam). Giữ để tương thích; dùng `remaining.turns` */
    turnsLeft: z.number().int().min(0).optional(),
    /** Hạn mức còn lại hôm nay (lượt lỗi AI không bị trừ) */
    remaining: z.lazy(() => RemainingSchema).optional()
  }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string().optional() })
]);

export const VoiceTurnResponseSchema = z.object({
  turnId: UuidSchema,
  transcript: z.string(),
  correctedText: z.string().optional(),
  explanation: z.string().optional(),
  audioUrl: UrlSchema.optional(),
  uiBlocks: z.array(AgentUIBlockSchema).default([]),
  remaining: z.lazy(() => RemainingSchema).optional()
});

export type AgentUIBlock = z.infer<typeof AgentUIBlockSchema>;
export type LegacyAgentUIBlock = z.infer<typeof LegacyAgentUIBlockSchema>;
export type InteractiveBlock = z.infer<typeof InteractiveBlockSchema>;
export type UiAction = z.infer<typeof UiActionSchema>;
export type VoiceTurnRequest = z.infer<typeof VoiceTurnRequestSchema>;
export type VoiceTurnResponse = z.infer<typeof VoiceTurnResponseSchema>;
export type ChatSummarizeRequest = z.input<typeof ChatSummarizeRequestSchema>;
export type ChatSummarizeResponse = z.infer<typeof ChatSummarizeResponseSchema>;
export type ChatEvent = z.infer<typeof ChatEventSchema>;
export type ChatCorrection = z.infer<typeof ChatCorrectionSchema>;
const QuotaCounterSchema = z.object({ used: z.number().int().min(0), limit: z.number().int().min(0) });

/**
 * Số lượt/đơn vị AI CÒN LẠI hôm nay của người dùng (đã trừ phần đã dùng; không âm). Gateway đính kèm vào kết quả
 * mọi route AI (chat/turn, speech, vision, culture, explain) để giao diện hiện "Còn N lượt" mà không gọi thêm /v1/quota.
 * Ngày hạn mức tính theo giờ Việt Nam (UTC+7): đổi ngày lúc 00:00 giờ Việt Nam.
 */
export const RemainingSchema = z.object({
  turns: z.number().int().min(0),
  llmTokens: z.number().int().min(0),
  sttSeconds: z.number().int().min(0),
  visionImages: z.number().int().min(0)
});

/** GĐ3: GET /v1/quota — hạn mức AI hôm nay (ngày theo giờ Việt Nam; resetAt = 00:00 giờ Việt Nam kế tiếp) */
export const QuotaStatusSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  resetAt: IsoDateTimeSchema,
  turns: QuotaCounterSchema,
  llmTokens: QuotaCounterSchema,
  sttSeconds: QuotaCounterSchema
});

/**
 * Thân lỗi 429 khi hết hạn mức ngày (rate-limit theo phút dùng mã khác).
 * `scope: 'global'` = trần dùng chung của CẢ APP hôm nay đã hết (không phải lỗi của riêng người dùng);
 * vắng `scope` = hết hạn mức riêng của người dùng.
 */
export const QuotaExceededSchema = z.object({
  error: z.literal('quota_exceeded'),
  capability: z.enum(['turn', 'llm', 'stt', 'tts', 'vision']),
  resetAt: IsoDateTimeSchema,
  scope: z.literal('global').optional(),
  message: z.string().optional()
});

/**
 * Thân lỗi 503 khi AI tạm bận: MỌI nguồn trong chuỗi dự phòng đều lỗi/quá tải/ngắt mạch. Khác `quota_exceeded`:
 * KHÔNG trừ lượt của người dùng; client hiện "Cu Tít đang bận, thử lại" kèm nút Thử lại.
 */
export const LlmBusySchema = z.object({
  error: z.literal('llm_busy'),
  /** gợi ý chờ bao lâu (giây) trước khi thử lại */
  retryAfterSec: z.number().int().min(1).optional(),
  message: z.string().optional()
});

export type QuotaStatus = z.infer<typeof QuotaStatusSchema>;
export type Remaining = z.infer<typeof RemainingSchema>;
export type NewWord = z.infer<typeof NewWordSchema>;
export type ChatHistoryItem = z.infer<typeof ChatHistoryItemSchema>;
