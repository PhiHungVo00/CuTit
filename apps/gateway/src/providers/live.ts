import { z } from 'zod';
import { LlmProviderError } from './llm.js';
import { httpError, networkError } from './openaiCompat.js';

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/auth_tokens';
const LIVE_URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';
export const LIVE_NEW_SESSION_SECONDS = 60;

export interface LiveMintOptions {
  systemInstruction: string;
  voice: string;
  expiresAt: Date;
  newSessionExpiresAt: Date;
}

export interface LiveProvider {
  mint(options: LiveMintOptions): Promise<{ token: string; model: string; url: string }>;
}

const TokenResponseSchema = z.object({ name: z.string().regex(/^auth_tokens\/[^\s/]+$/) });
const badOutput = () =>
  new LlmProviderError(502, 'llm_bad_output', 'Dịch vụ Live trả về dữ liệu không hợp lệ');

export class GeminiLiveProvider implements LiveProvider {
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly timeoutMs = 5000,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  async mint({ systemInstruction, voice, expiresAt, newSessionExpiresAt }: LiveMintOptions) {
    const body = {
      uses: 1,
      expireTime: expiresAt.toISOString(),
      newSessionExpireTime: newSessionExpiresAt.toISOString(),
      bidiGenerateContentSetup: {
        model: `models/${this.model}`,
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } }
        },
        systemInstruction: { parts: [{ text: systemInstruction }] },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        contextWindowCompression: { slidingWindow: {} },
        sessionResumption: {}
      }
    };

    const signal = AbortSignal.timeout(this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.apiKey },
        body: JSON.stringify(body),
        redirect: 'error',
        signal
      });
    } catch {
      // Lỗi gốc có thể chứa khóa từ yêu cầu hoặc phản hồi.
      throw networkError(signal.aborted ? signal.reason : new Error('Không kết nối được dịch vụ Live'));
    }
    if (!response.ok) throw httpError(response);

    let raw: unknown;
    try {
      raw = await response.json();
    } catch {
      if (signal.aborted) throw networkError(signal.reason);
      throw badOutput();
    }
    const parsed = TokenResponseSchema.safeParse(raw);
    if (!parsed.success) throw badOutput();

    return { token: parsed.data.name, model: this.model, url: LIVE_URL };
  }
}
