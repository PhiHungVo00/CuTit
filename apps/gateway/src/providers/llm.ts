import type { GatewayConfig } from '../config.js';
import { GatewayError } from '../pipeline/RequestPipeline.js';

/**
 * Năng lực "sinh JSON có cấu trúc" trừu tượng (Nguyên tắc 4): code nghiệp vụ gọi `llm.generateJson`,
 * không gọi tên hãng. Đổi nhà cung cấp = thêm một lớp implements LlmProvider + sửa createLlmProvider.
 * Đầu ra luôn là JSON theo schema; nơi gọi BẮT BUỘC xác thực lại bằng Zod (Nguyên tắc 6).
 */
export type LlmPart = { text: string } | { inline: { mimeType: string; base64: string } };

export interface LlmTurn {
  role: 'user' | 'model';
  parts: LlmPart[];
}

export interface JsonRequest {
  system: string;
  turns: LlmTurn[];
  /** Schema đầu ra theo tập con OpenAPI 3 của nhà cung cấp. */
  schema: Record<string, unknown>;
  maxOutputTokens?: number;
  temperature?: number;
  /**
   * Bộ kiểm đầu ra của nơi gọi (thường là `schema.safeParse(json).success`, Nguyên tắc 6). Dùng trong chuỗi dự phòng:
   * JSON sai => thử nguồn kế thay vì trả lỗi. Không đặt => chuỗi chỉ kiểm "là JSON".
   */
  accept?: (json: unknown) => boolean;
  /** Lỗi Zod đã lược bỏ giá trị và thông báo, chỉ chứa đường dẫn trường theo schema và mã lỗi. */
  outputIssues?: (json: unknown) => OutputIssue[];
  /** Giới hạn thời gian riêng cho lần gọi này (chuỗi dự phòng chia ngân sách thời gian giữa các nguồn) */
  timeoutMs?: number;
  /** Lần sửa đầu ra chỉ được gửi một yêu cầu, kể cả khi nguồn từ chối cấu hình JSON. */
  skipFormatFallback?: boolean;
}

export interface JsonResult {
  json: unknown;
  /** tổng token thật nhà cung cấp tính (để đối soát quota) */
  tokens: number;
  /** nguồn đã trả lời (vd. "openrouter:google/gemma-3-27b-it:free"); chỉ tên, không bao giờ chứa khóa */
  provider?: string;
  output?: OutputMetadata;
}

export interface OutputIssue {
  path: (string | number)[];
  code: string;
}

interface OutputMetadata {
  finishReason?: string;
  outputChars?: number;
  envelopeChars?: number;
}

const FINISH_REASONS = new Set([
  'STOP', 'MAX_TOKENS', 'SAFETY', 'RECITATION', 'LANGUAGE', 'OTHER', 'BLOCKLIST',
  'PROHIBITED_CONTENT', 'SPII', 'MALFORMED_FUNCTION_CALL', 'FINISH_REASON_UNSPECIFIED',
  'stop', 'length', 'content_filter', 'tool_calls', 'function_call',
]);

export function outputMetadata(text: string, finishReason?: string): OutputMetadata {
  return {
    outputChars: text.length,
    finishReason: finishReason === undefined ? undefined
      : FINISH_REASONS.has(finishReason) ? finishReason : 'unknown',
  };
}

export interface LlmProvider {
  readonly name: string;
  /** Nhận ảnh (`inline` image/*) trong lượt hội thoại. Vắng = coi như CÓ (tương thích bản cũ). */
  readonly supportsImage?: boolean;
  /** Nhận âm thanh (`inline` audio/*) trong lượt hội thoại. Vắng = coi như CÓ. */
  readonly supportsAudio?: boolean;
  generateJson(req: JsonRequest): Promise<JsonResult>;
}

/** Lỗi từ nhà cung cấp AI, kèm thông tin để chuỗi dự phòng/ngắt mạch quyết định (không xuống client) */
export class LlmProviderError extends GatewayError {
  constructor(
    statusCode: number,
    code: string,
    message: string,
    /** mã HTTP của nhà cung cấp (nếu có) */
    public readonly upstreamStatus?: number,
    /** nhà cung cấp gợi ý chờ (Retry-After), ms */
    public readonly retryAfterMs?: number
  ) {
    super(statusCode, code, message);
  }
}

export class LlmOutputError extends LlmProviderError {
  constructor(
    readonly reason: 'invalid_envelope' | 'empty_output' | 'invalid_json' | 'truncated' | 'schema' | 'accept',
    readonly output?: OutputMetadata,
    readonly issues?: OutputIssue[],
  ) {
    super(502, 'llm_bad_output', reason === 'truncated'
      ? 'Dịch vụ AI dừng khi chạm giới hạn token' : 'Dịch vụ AI trả về dữ liệu không đúng định dạng');
  }
}

/** Đọc phản hồi nhập AI và chỉ lưu độ dài nếu vỏ JSON sai. */
export async function readImportEnvelope<T>(res: Response): Promise<T> {
  const body = await res.text();
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new LlmOutputError('invalid_envelope', { envelopeChars: body.length });
  }
}

interface RateLimitDetail {
  '@type'?: string;
  reason?: string;
  violations?: { quotaId?: unknown; quotaMetric?: unknown }[];
  retryDelay?: unknown;
}

function isQuotaExhausted(markers: unknown[], details: RateLimitDetail[]): boolean {
  // Gemini dùng câu "exceeded your current quota" cả khi chạm giới hạn theo phút.
  if (markers.some((marker) => typeof marker === 'string' &&
    /insufficient[_ ]quota|quota[_ ]exhausted|(?:daily|monthly) (?:quota|limit)|per[ _-]?(?:day|month)|billing[_ ]hard[_ ]limit|\blimit:\s*0\b(?!\.\d)/i.test(marker))) return true;

  return details.some((detail) => {
    if (detail?.reason === 'QUOTA_EXHAUSTED' || detail?.reason === 'BILLING_HARD_LIMIT_REACHED') return true;
    if (detail?.['@type'] !== 'type.googleapis.com/google.rpc.QuotaFailure' || !Array.isArray(detail.violations)) return false;
    return detail.violations.some((violation) =>
      [violation?.quotaId, violation?.quotaMetric].some((value) =>
        typeof value === 'string' && /per[ _-]?(?:day|month)|daily|monthly/i.test(value)));
  });
}

/** Chỉ phân tích lỗi nguồn để quyết định retry. Không đưa thân lỗi vào thông báo hoặc log. */
export async function importHttpError(res: Response): Promise<LlmProviderError> {
  const status = res.status;
  let retryAfterMs = parseRetryAfter(res.headers.get('retry-after'));
  let quotaExhausted = status === 402;
  if (status === 429) {
    const data = await res.json().catch(() => null) as { error?: {
      code?: unknown; type?: unknown; message?: unknown; details?: RateLimitDetail[];
    } } | null;
    const error = data?.error;
    const details = Array.isArray(error?.details) ? error.details : [];
    quotaExhausted = isQuotaExhausted([error?.code, error?.type, error?.message], details);
    for (const detail of details) {
      if (detail?.['@type'] !== 'type.googleapis.com/google.rpc.RetryInfo') continue;
      const delay = detail.retryDelay;
      if (typeof delay !== 'string' || !/^\d+(?:\.\d+)?s$/.test(delay)) continue;
      const hintedMs = parseRetryAfter(delay.slice(0, -1));
      if (hintedMs !== undefined) retryAfterMs = Math.max(retryAfterMs ?? 0, hintedMs);
    }
  }
  if (quotaExhausted) return new LlmProviderError(503, 'llm_quota_exhausted', 'Dịch vụ AI đã hết hạn mức', status, retryAfterMs);
  return new LlmProviderError(status === 429 ? 503 : 502, status === 429 ? 'llm_busy' : 'llm_unavailable',
    `Dịch vụ AI lỗi (${status})`, status, retryAfterMs);
}

/** Retry-After (giây hoặc ngày HTTP) -> ms; không hợp lệ => undefined */
export function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const sec = Number(value);
  if (Number.isFinite(sec) && sec > 0) return Math.min(sec, 3600) * 1000;
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.min(Math.max(at - Date.now(), 0), 3600_000) || undefined;
}

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  usageMetadata?: { totalTokenCount?: number };
  promptFeedback?: { blockReason?: string };
}

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

/** Bộ điều hợp Gemini (REST generateContent). Khóa gửi qua header, không bao giờ nằm trong URL hay log. */
export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini';
  readonly supportsImage = true;
  readonly supportsAudio = true;

  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly timeoutMs: number,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  async generateJson(req: JsonRequest): Promise<JsonResult> {
    const body = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: req.turns.map((t) => ({
        role: t.role,
        parts: t.parts.map((p) => ('text' in p ? { text: p.text } : { inlineData: { mimeType: p.inline.mimeType, data: p.inline.base64 } }))
      })),
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: req.schema,
        maxOutputTokens: req.maxOutputTokens ?? 1024,
        temperature: req.temperature ?? 0.6
      }
    };

    let res: Response;
    try {
      res = await this.fetchImpl(`${ENDPOINT}/${this.model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Math.min(req.timeoutMs ?? this.timeoutMs, this.timeoutMs))
      });
    } catch (err) {
      const timeout = (err as Error).name === 'TimeoutError' || (err as Error).name === 'AbortError';
      throw new LlmProviderError(timeout ? 504 : 502, timeout ? 'llm_timeout' : 'llm_unavailable', timeout ? 'Dịch vụ AI phản hồi quá lâu' : 'Không kết nối được dịch vụ AI');
    }

    if (!res.ok) {
      // Không chuyển nguyên văn lỗi nhà cung cấp xuống client (có thể lộ chi tiết cấu hình)
      if (req.outputIssues) throw await importHttpError(res);
      const status = res.status === 429 ? 503 : 502;
      throw new LlmProviderError(status, res.status === 429 ? 'llm_busy' : 'llm_unavailable', `Dịch vụ AI lỗi (${res.status})`, res.status, parseRetryAfter(res.headers.get('retry-after')));
    }

    // Lỗi phân tích JSON của Node chép lại một đoạn thân phản hồi: luôn đổi thành lỗi chỉ có độ dài.
    const data = await readImportEnvelope<GeminiResponse>(res);
    if (data?.promptFeedback?.blockReason) throw new GatewayError(422, 'llm_blocked', 'Nội dung bị bộ lọc an toàn từ chối');
    const candidate = data?.candidates?.[0];
    const parts = candidate?.content?.parts;
    const text = Array.isArray(parts) ? parts.filter((p) => !p?.thought && typeof p?.text === 'string').map((p) => p.text).join('') : '';
    const output = outputMetadata(text, candidate?.finishReason);
    if (candidate?.finishReason === 'MAX_TOKENS') {
      throw new LlmOutputError('truncated', output);
    }
    if (req.outputIssues && ['SAFETY', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII'].includes(candidate?.finishReason ?? '')) {
      throw new GatewayError(422, 'llm_blocked', 'Nội dung bị bộ lọc an toàn từ chối');
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new LlmOutputError(text.trim() ? 'invalid_json' : 'empty_output', output);
    }
    return { json, tokens: data.usageMetadata?.totalTokenCount ?? 0, provider: `gemini:${this.model}`, ...(req.outputIssues && { output }) };
  }
}
