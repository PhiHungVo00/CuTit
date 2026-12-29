import { z } from 'zod';
import { foldVietnamese, type RoleplayScenario } from '@vietlearning/content';
import { LegacyAgentUIBlockType, type AgentUIBlockType, type ChatHistoryItem, type UiAction } from '@vietlearning/contracts';
import { SystemPromptBuilder } from '@vietlearning/prompts';
import type { LlmProvider, LlmTurn } from '../../providers/llm.js';
import type { TutorInput, TutorResult } from './mockTutor.js';
import { buildInteractiveBlocks, uiActionContext } from './interactiveBlocks.js';
import { filterNewWords } from './newWords.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';

export interface LiveTutorInput extends TutorInput {
  dialect: 'north' | 'central' | 'south';
  level: number;
  explanationLanguage: 'vi' | 'en';
  mode: 'chat' | 'call';
  /** tóm tắt cuộc trò chuyện (≤ 600 ký tự) */
  summary?: string;
  /** ảnh người học cho xem (lượt này đi VISION_CHAIN) */
  image?: { mimeType: 'image/jpeg' | 'image/png'; base64: string };
  /** Các loại khối bấm được client hiểu (chỉ chat tự do mới sinh) */
  supportedBlocks?: AgentUIBlockType[];
  /** Người học vừa bấm thẻ tương tác trong app (chỉ chat tự do mới dùng) */
  uiAction?: UiAction;
  /** Id lượt — gốc id khối mới (vắng thì không dựng khối mới) */
  turnId?: string;
}

export interface TutorTurn extends TutorResult {
  mock: boolean;
  tokens: number;
  /** nguồn AI đã trả lời (chỉ tên); vắng khi là bộ giả lập */
  provider?: string;
}

/** Schema đầu ra gửi cho LLM (tập con OpenAPI) — khớp với LlmTutorOutput bên dưới */
const OUTPUT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    reply: { type: 'STRING' },
    correction: {
      type: 'OBJECT',
      nullable: true,
      properties: { original: { type: 'STRING' }, corrected: { type: 'STRING' }, explanation: { type: 'STRING' } },
      required: ['original', 'corrected', 'explanation']
    },
    blocks: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { type: { type: 'STRING', enum: LegacyAgentUIBlockType.options }, title: { type: 'STRING' }, note: { type: 'STRING' } },
        required: ['type', 'title', 'note']
      }
    },
    completedTasks: { type: 'ARRAY', items: { type: 'INTEGER' } },
    newWords: {
      type: 'ARRAY',
      items: { type: 'OBJECT', properties: { vi: { type: 'STRING' }, en: { type: 'STRING' } }, required: ['vi', 'en'] }
    }
  },
  required: ['reply', 'correction', 'blocks', 'completedTasks', 'newWords']
} as const;

/** Trường quiz (nullable như correction) — chỉ khai trong schema khi client hiểu quiz_choice */
const QUIZ_FIELD_SCHEMA = {
  type: 'OBJECT',
  nullable: true,
  properties: {
    prompt: { type: 'STRING' },
    options: { type: 'ARRAY', items: { type: 'STRING' } },
    answerIndex: { type: 'INTEGER' },
    reason: { type: 'STRING' }
  },
  required: ['prompt', 'options', 'answerIndex', 'reason']
} as const;

function outputSchema(quickReplies: boolean, quiz: boolean) {
  if (!quickReplies && !quiz) return OUTPUT_SCHEMA;
  const properties: Record<string, unknown> = { ...OUTPUT_SCHEMA.properties };
  const required: string[] = [...OUTPUT_SCHEMA.required];
  if (quickReplies) {
    properties.quickReplies = { type: 'ARRAY', items: { type: 'STRING' } };
    required.push('quickReplies');
  }
  if (quiz) {
    properties.quiz = QUIZ_FIELD_SCHEMA;
    required.push('quiz');
  }
  return { ...OUTPUT_SCHEMA, properties, required };
}

/** Nguyên tắc 6: không tin đầu ra LLM — xác thực, cắt độ dài, lọc chỉ số nhiệm vụ ngoài phạm vi */
const LlmTutorOutput = z.object({
  reply: z.string().trim().min(1).max(800),
  correction: z
    .object({ original: z.string().trim().max(500), corrected: z.string().trim().min(1).max(500), explanation: z.string().trim().max(500) })
    .nullable()
    .catch(null),
  blocks: z
    .array(z.object({ type: LegacyAgentUIBlockType, title: z.string().trim().min(1).max(80), note: z.string().trim().max(300) }))
    .catch([]),
  completedTasks: z.array(z.number().int()).catch([]),
  newWords: z.array(z.object({ vi: z.string(), en: z.string() })).catch([]),
  // 2 trường khối bấm được: nhận thô, .catch riêng để dữ liệu hỏng không làm hỏng `accept`/cả lượt
  quickReplies: z.unknown().optional().catch(undefined),
  quiz: z.unknown().optional().catch(undefined)
});

/** Mỗi loại block hiển thị một trường văn bản khác nhau (xem AgentBlockView phía client) */
const FIELD: Record<LegacyAgentUIBlockType, string> = {
  culture_pill: 'tip',
  honorific_card: 'note',
  pitch_visualizer: 'note',
  adaptive_drill: 'note',
  dialect_switch: 'note'
};

function toTurns(history: ChatHistoryItem[], userText: string, image?: LiveTutorInput['image'], context?: string) {
  const turns: LlmTurn[] = history.map((h) => ({ role: h.role === 'user' ? ('user' as const) : ('model' as const), parts: [{ text: h.text }] }));
  const text = context ? `${userText}\n\n${context}` : userText;
  turns.push({ role: 'user', parts: image ? [{ inline: { mimeType: image.mimeType, base64: image.base64 } }, { text }] : [{ text }] });
  // Gemini yêu cầu lượt đầu là user: bỏ các lượt model đứng đầu
  while (turns.length > 1 && turns[0].role === 'model') turns.shift();
  return turns;
}

const skeleton = (s: string) => foldVietnamese(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Gọi thoại: câu người học là bản chép lời tự động, nên lời sửa CHỈ khác dấu thanh / viết hoa / dấu câu là lỗi
 * của bộ chép lời chứ không phải của người học => bỏ (chốt chặn tất định, không chỉ dựa vào prompt — Nguyên tắc 6).
 */
export function dropTranscriptionNoise(turn: TutorTurn, input: Pick<LiveTutorInput, 'mode' | 'userText'>): TutorTurn {
  if (input.mode !== 'call' || !turn.correction) return turn;
  return skeleton(turn.correction.corrected) === skeleton(input.userText) ? { ...turn, correction: undefined } : turn;
}

const letters = (s: string) => s.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** "tôi" và "mình" đều đúng khi tự xưng: lời sửa CHỈ đổi qua lại hai từ này thì không phải lỗi => bỏ. */
export function dropPronounSwap(turn: TutorTurn, input: Pick<LiveTutorInput, 'userText'>): TutorTurn {
  if (!turn.correction) return turn;
  const said = letters(input.userText);
  const fixed = letters(turn.correction.corrected);
  const self = (w: string) => w === 'tôi' || w === 'mình';
  const onlySwap =
    said.length === fixed.length &&
    said.join(' ') !== fixed.join(' ') &&
    said.every((w, i) => w === fixed[i] || (self(w) && self(fixed[i])));
  return onlySwap ? { ...turn, correction: undefined } : turn;
}

export interface Tutor {
  readonly live: boolean;
  /** Kiểm tra ĐÚNG chuỗi của lượt này, trước khi route giữ hạn mức hay mở SSE. */
  available(hasImage: boolean): boolean;
  turn(input: LiveTutorInput): Promise<TutorTurn>;
}

export function createTutor(llm: LlmProvider | null, log?: { warn: (o: object, msg: string) => void }, vision: LlmProvider | null = llm): Tutor {
  const sourceFor = (hasImage: boolean) => hasImage ? vision : llm;
  /** uiAction chỉ thêm ngữ cảnh ở chat tự do; nhập vai/gọi thoại thì bỏ qua ngữ cảnh */
  const actionOf = (input: LiveTutorInput): UiAction | undefined =>
    input.uiAction && !input.scenario && input.mode !== 'call' ? input.uiAction : undefined;
  /** Lượt có uiAction thì correction luôn undefined. */
  const finalize = (input: LiveTutorInput, turn: TutorTurn): TutorTurn =>
    input.uiAction ? { ...turn, correction: undefined } : turn;

  return {
    live: Boolean(llm || vision),
    available: (hasImage) => Boolean(sourceFor(hasImage)),
    async turn(input) {
      // Lượt có ảnh đi VISION_CHAIN, lượt chữ đi LLM_CHAIN. Thiếu nguồn nào báo lỗi nguồn đó, không tạo kết quả giả.
      const source = sourceFor(Boolean(input.image));
      if (!source) {
        // Bảo vệ cả nơi gọi trực tiếp: chưa gọi nguồn nào, không giữ trần chung nếu bên gọi đã giữ hạn mức.
        throw Object.assign(new GatewayError(503, 'llm_busy', 'Cu Tít đang bận, thử lại sau ít giây'), { providerCalls: 0 });
      }
      const scenario: RoleplayScenario | undefined = input.scenario;
      const freeChat = !scenario && input.mode !== 'call';
      const supported = new Set(input.supportedBlocks ?? []);
      const allowQuick = freeChat && supported.has('quick_replies');
      const allowQuiz = freeChat && supported.has('quiz_choice');
      const interactive = allowQuick || allowQuiz;
      const action = actionOf(input);
      const system = new SystemPromptBuilder()
        .setPersona(input.persona)
        .setLevel(input.level)
        .setDialect(input.dialect)
        .setCorrectionLevel(input.correctionLevel)
        .setExplanationLanguage(input.explanationLanguage)
        .setScenario(scenario ? { title: scenario.title, location: scenario.location, tasks: scenario.tasks } : null)
        .setMode(input.mode)
        .setSummary(input.summary)
        .setHasImage(Boolean(input.image))
        .setInteractive({ quickReplies: allowQuick, quiz: allowQuiz })
        .build();

      try {
        const { json, tokens, provider } = await source.generateJson({
          system,
          turns: toTurns(input.history, input.userText, input.image, action ? uiActionContext(action) : undefined),
          schema: interactive ? outputSchema(allowQuick, allowQuiz) : OUTPUT_SCHEMA,
          maxOutputTokens: interactive ? 900 : input.mode === 'call' ? 300 : 700,
          // JSON sai Zod => chuỗi dự phòng thử nguồn kế (Nguyên tắc 6)
          accept: (j) => LlmTutorOutput.safeParse(j).success
        });
        const out = LlmTutorOutput.parse(json);
        const taskCount = scenario?.tasks.length ?? 0;
        const correction =
          input.correctionLevel !== 'off' && out.correction && out.correction.corrected !== input.userText.trim()
            ? { original: input.userText, corrected: out.correction.corrected, explanation: out.correction.explanation }
            : undefined;
        const legacyBlocks = scenario
          ? []
          : out.blocks.slice(0, 2).map((b, i) => ({ id: `b-${i}-${b.type}`, type: b.type, title: b.title, payload: { [FIELD[b.type]]: b.note } }));
        const interactiveBlocks = interactive
          ? buildInteractiveBlocks(
              { quiz: out.quiz, quickReplies: out.quickReplies },
              {
                turnId: input.turnId ?? '',
                supportedBlocks: input.supportedBlocks,
                title: input.explanationLanguage === 'en' ? 'Quick practice' : 'Luyện tập nhanh'
              }
            )
          : [];
        return finalize(input, dropPronounSwap(dropTranscriptionNoise({
          reply: out.reply,
          correction,
          blocks: [...legacyBlocks, ...interactiveBlocks].slice(0, 4),
          completedTasks: [...new Set(out.completedTasks.filter((t) => t >= 0 && t < taskCount))].sort((a, b) => a - b),
          newWords: filterNewWords(out.reply, out.newWords),
          mock: false,
          tokens,
          provider
        }, input), input));
      } catch (err) {
        // Đã cấu hình AI thật mà hết chuỗi dự phòng: báo `llm_busy` (503) để giao diện hiện "Cu Tít đang bận, thử lại"
        // và nơi gọi hoàn lại lượt. KHÔNG trả lời mẫu trá hình làm AI.
        log?.warn({ err: (err as Error).message }, 'tutor LLM failed (chain exhausted)');
        if (err instanceof GatewayError) throw err;
        throw new GatewayError(503, 'llm_busy', 'Cu Tít đang bận, thử lại sau ít giây');
      }
    }
  };
}
