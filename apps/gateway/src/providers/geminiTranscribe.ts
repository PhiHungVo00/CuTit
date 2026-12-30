import { z } from 'zod';
import { GatewayError } from '../pipeline/RequestPipeline.js';
import { STT_MIME } from '../services/ai/tasks.js';
import { LlmProviderError } from './llm.js';
import { httpError, networkError } from './openaiCompat.js';
import type { SttAudio, SttProvider, SttResult } from './stt.js';

/**
 * STT chuyên dụng Gemini Transcribe (REST interactions), khóa chỉ ở header x-goog-api-key.
 * Phản hồi được xác thực bằng Zod; không chép thân lỗi nhà cung cấp vào log/thông báo.
 */

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const MAX_VOCABULARY = 100;

const GeminiContentSchema = z
  .object({
    type: z.string(),
    text: z.string().optional()
  })
  .passthrough();

const GeminiStepSchema = z
  .object({
    type: z.string(),
    content: z.array(GeminiContentSchema).optional()
  })
  .passthrough();

const GeminiTranscribeResponseSchema = z
  .object({
    status: z.string(),
    usage: z.object({ total_tokens: z.number().optional() }).passthrough().optional(),
    steps: z.array(GeminiStepSchema).optional()
  })
  .passthrough();

const badOutput = () =>
  new LlmProviderError(502, 'llm_bad_output', 'Dịch vụ nhận dạng giọng nói trả về dữ liệu không hợp lệ');

export class GeminiTranscribeProvider implements SttProvider {
  readonly name: string;

  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly languageCode = 'vi-VN',
    private readonly timeoutMs = 8000,
    private readonly fetchImpl: typeof fetch = fetch
  ) {
    this.name = `gemini-stt:${model}`;
  }

  async transcribe(audio: SttAudio): Promise<SttResult> {
    const mimeType = STT_MIME[audio.mimetype];
    if (!mimeType) {
      throw new GatewayError(415, 'unsupported_audio_type', 'Nhận dạng giọng nói cần âm thanh WAV hoặc OGG');
    }

    const vocabulary = (audio.vocabulary ?? []).slice(0, MAX_VOCABULARY);
    const transcriptionConfig: Record<string, unknown> = { language_codes: [this.languageCode] };
    if (vocabulary.length > 0) transcriptionConfig.custom_vocabulary = vocabulary;

    const body = {
      model: this.model,
      store: false,
      input: [{ type: 'audio', data: audio.bytes.toString('base64'), mime_type: mimeType }],
      generation_config: { transcription_config: transcriptionConfig }
    };

    let res: Response;
    try {
      res = await this.fetchImpl(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Math.min(audio.timeoutMs ?? this.timeoutMs, this.timeoutMs))
      });
    } catch (err) {
      throw networkError(err);
    }
    if (!res.ok) throw httpError(res);

    let raw: unknown;
    try {
      raw = await res.json();
    } catch {
      throw badOutput();
    }
    const parsed = GeminiTranscribeResponseSchema.safeParse(raw);
    if (!parsed.success || parsed.data.status !== 'completed') throw badOutput();

    const text = (parsed.data.steps ?? [])
      .filter((s) => s.type === 'model_output')
      .flatMap((s) => s.content ?? [])
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text as string)
      .join('')
      .trim()
      .slice(0, 500);

    return {
      text,
      confidence: 1,
      tokens: parsed.data.usage?.total_tokens ?? 0,
      provider: this.name
    };
  }
}
