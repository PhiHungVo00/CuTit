import { pcm16ToWav, readWavInfo } from '@vietlearning/audio-dsp';
import { CONTENT_TTS_MAX_PROVIDER_MS } from '@vietlearning/contracts/api';
import type { GatewayConfig } from '../config.js';
import { GatewayError } from '../pipeline/RequestPipeline.js';

/**
 * Năng lực "đọc văn bản" trừu tượng (Nguyên tắc 4): code gọi `tts.synthesize`, không gọi tên hãng.
 * Giọng theo miền (D9): Gemini TTS với prompt dạng "director's notes" — chỉ dẫn giọng TÁCH khỏi phần lời
 * (TRANSCRIPT), yêu cầu đọc đúng nguyên văn. Ghép chỉ dẫn vào cùng câu thì model đọc luôn chỉ dẫn và tự đổi từ;
 * `systemInstruction` bị model TTS từ chối (400) — xem kế hoạch tổng mục 9 (D9).
 */
export type Dialect = 'north' | 'central' | 'south';

export interface TtsProvider {
  readonly name: string;
  readonly model: string;
  readonly voice: string;
  /** đổi prompt => đổi phiên bản => khóa cache mới (không dùng lại âm thanh của prompt cũ) */
  readonly promptVersion: string;
  /** giọng riêng theo miền (nhà cung cấp có giọng mẫu từng miền); không có => dùng `voice` cho mọi miền */
  voiceFor?(dialect: Dialect): string;
  synthesize(req: { text: string; dialect: Dialect; seed?: number }): Promise<{ wav: Uint8Array }>;
}

export const TTS_PROMPT_VERSION = 'd9-v1';
const TTS_38_PROMPT_VERSION = 'd9-v2';

const hasStructuredSpeech = (model: string): boolean =>
  model === 'gemini-3.8-flash-tts' || model === 'gemini-3.8-flash-lite-tts';

const ACCENT: Record<Dialect, string> = {
  north: 'Northern Vietnamese (Hanoi)',
  central: 'Central Vietnamese (Hue)',
  south: 'Southern Vietnamese (Saigon)'
};

/** Prompt director's notes: hồ sơ giọng + chỉ dẫn, rồi TRANSCRIPT riêng ở cuối. */
export function directorPrompt(text: string, dialect: Dialect): string {
  return [
    '# AUDIO PROFILE',
    'A friendly Vietnamese language teacher.',
    "## DIRECTOR'S NOTES",
    `Accent: native ${ACCENT[dialect]} accent, natural pronunciation and tones.`,
    'Pacing: moderate, clear.',
    'Read ONLY the transcript, word for word. Do not add or change any words.',
    '## TRANSCRIPT',
    text.normalize('NFC').trim()
  ].join('\n');
}

/** Khóa cache gồm model + giọng + phiên bản prompt (đổi bất kỳ cái nào => tệp mới) */
export const ttsVoiceId = (p: Pick<TtsProvider, 'model' | 'voice' | 'promptVersion' | 'voiceFor'>, dialect?: Dialect) =>
  `${p.model}/${(dialect && p.voiceFor?.(dialect)) || p.voice}/${p.promptVersion}`;

interface GeminiAudioResponse {
  candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] } }[];
}

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

// At least two complete PCM16 frames and some nonzero sample data. This only
// detects structurally tiny or digital-silence responses; it does not grade
// pronunciation, loudness, or whether the audio matches the requested words.
const hasPcmSignal = (bytes: Uint8Array): boolean =>
  bytes.length >= 4 && bytes.length % 2 === 0 && bytes.some(byte => byte !== 0);

const badGeminiOutput = (): GatewayError =>
  new GatewayError(502, 'tts_bad_output', 'Dịch vụ đọc không trả âm thanh hợp lệ');

/** readWavInfo chấp nhận dữ liệu ghi âm bị cắt; với WAV mới từ provider cần đủ các chunk. */
function completeGeminiWav(bytes: Uint8Array, dataBytes: number): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) !== bytes.length - 8) return false;
  let offset = 12;
  let formatSeen = false;
  let dataSeen = false;
  while (offset + 8 <= bytes.length) {
    const name = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    offset = start + size + size % 2;
    if (offset > bytes.length) return false;
    if (name === 'fmt ') {
      if (formatSeen || size < 16 || view.getUint32(start + 8, true) !== 48000 ||
          view.getUint16(start + 12, true) !== 2) return false;
      formatSeen = true;
    } else if (name === 'data') {
      if (!formatSeen || dataSeen || size !== dataBytes || !hasPcmSignal(bytes.subarray(start, start + size))) return false;
      dataSeen = true;
    }
  }
  return formatSeen && dataSeen && offset === bytes.length;
}

export class GeminiTtsProvider implements TtsProvider {
  readonly name = 'gemini-tts';
  get promptVersion(): string {
    return hasStructuredSpeech(this.model) ? TTS_38_PROMPT_VERSION : TTS_PROMPT_VERSION;
  }

  constructor(
    private readonly apiKey: string,
    readonly model: string,
    readonly voice: string,
    private readonly timeoutMs = 60_000,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  async synthesize({ text, dialect }: { text: string; dialect: Dialect }): Promise<{ wav: Uint8Array }> {
    const structured = hasStructuredSpeech(this.model);
    // Gemini 3.8 đọc nguyên văn text; chỉ dẫn phải ở speech_metadata, không nằm trong câu đọc.
    const body = structured
      ? {
          contents: [{ role: 'user', parts: [{
            text: text.normalize('NFC').trim(),
            speech_metadata: { style: `Friendly Vietnamese teacher, native ${ACCENT[dialect]} accent, natural pronunciation, moderate pace, clear.` }
          }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: { voiceConfig: { voice: this.voice } },
            responseFormat: { audio: { mimeType: 'AUDIO_WAV', sampleRate: 24000 } }
          }
        }
      : {
          contents: [{ parts: [{ text: directorPrompt(text, dialect) }] }],
          generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: this.voice } } } }
        };
    let res: Response;
    try {
      res = await this.fetchImpl(`${ENDPOINT}/${this.model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.apiKey },
        // Không chuyển tiếp header khóa API sang URL chuyển hướng.
        redirect: 'error',
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs)
      });
    } catch {
      throw new GatewayError(502, 'tts_unavailable', 'Không kết nối được dịch vụ đọc');
    }
    // 429 = hết hạn mức của dự án/model => script dựng sẵn phải dừng êm
    if (res.status === 429) throw new GatewayError(429, 'tts_quota_exhausted', 'Hết hạn mức đọc trong ngày');
    if (!res.ok) throw new GatewayError(502, 'tts_unavailable', `Dịch vụ đọc lỗi (${res.status})`);

    let data: GeminiAudioResponse;
    try { data = (await res.json()) as GeminiAudioResponse; }
    catch (err) {
      // SyntaxError chép lại một đoạn thân phản hồi, không để nó lọt vào log
      if (structured || err instanceof SyntaxError) throw badGeminiOutput();
      throw err;
    }
    // The structured provider's upstream response is untrusted: a malformed
    // JSON shape or MIME/data value must be a typed, redacted provider failure.
    const parts = structured && Array.isArray(data?.candidates) ? data.candidates[0]?.content?.parts : undefined;
    const inline = structured
      ? (Array.isArray(parts) ? parts.find(p => p?.inlineData?.data)?.inlineData : undefined)
      : data.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data)?.inlineData;
    if (structured && (typeof inline?.data !== 'string' || !inline.data || typeof inline.mimeType !== 'string')) {
      throw badGeminiOutput();
    }
    if (!inline?.data) throw new GatewayError(502, 'tts_bad_output', 'Dịch vụ đọc không trả âm thanh');
    const bytes = Uint8Array.from(Buffer.from(inline.data, 'base64'));
    const mime = (inline.mimeType ?? '').toLowerCase();
    if (mime.startsWith('audio/wav') || mime.startsWith('audio/x-wav') || (structured && mime === 'audio_wav')) {
      if (structured) {
        // Không ghi WAV rỗng/hỏng vào bộ nhớ đệm do upstream chỉ gắn MIME audio/wav.
        let info: ReturnType<typeof readWavInfo> = null;
        try { info = readWavInfo(bytes); } catch { /* header hỏng */ }
        if (!info || info.sampleRate !== 24000 || info.channels !== 1 || info.bitsPerSample !== 16 ||
            info.dataBytes < 4 || info.dataBytes % 2 !== 0 || !completeGeminiWav(bytes, info.dataBytes)) {
          throw new GatewayError(502, 'tts_bad_output', 'Dịch vụ đọc không trả WAV PCM16 mono 24 kHz hợp lệ');
        }
      }
      return { wav: bytes };
    }
    // PCM thô: audio/L16;codec=pcm;rate=24000 (mặc định 24 kHz nếu thiếu)
    if (mime.startsWith('audio/l16') || mime.includes('pcm')) {
      const rate = Number(/rate=(\d+)/.exec(mime)?.[1]) || 24000;
      if (structured) {
        const [mediaType, ...params] = mime.split(';').map((part) => part.trim());
        const incompatible = params.some((part) => {
          const [name, value] = part.split('=').map((item) => item.trim());
          return (name === 'rate' && value !== '24000') || (name === 'channels' && value !== '1');
        });
        if (mediaType !== 'audio/l16' || incompatible || rate !== 24000 || !hasPcmSignal(bytes)) {
          throw new GatewayError(502, 'tts_bad_output', 'Dịch vụ đọc không trả PCM16 mono 24 kHz hợp lệ');
        }
      }
      return { wav: pcm16ToWav(bytes, rate) };
    }
    if (structured) throw badGeminiOutput();
    throw new GatewayError(502, 'tts_bad_output', `Định dạng âm thanh lạ: ${mime || 'không rõ'}`);
  }
}

/**
 * TTS qua máy chủ kiểu OpenAI `POST {base}/audio/speech` — vd. `tools/tts-local` (VieNeu-TTS chạy trên máy, Apache-2.0).
 * Giọng do cấu hình chọn theo miền (giọng mẫu đã là giọng bản xứ từng miền), không cần prompt chỉ dẫn.
 */
export class OpenAiCompatTtsProvider implements TtsProvider {
  readonly name = 'openai-compatible-tts';
  /** đổi tham số lấy mẫu/khử nhiễu ở máy chủ local => tăng số này để không dùng lại tệp cũ */
  readonly promptVersion = 'oai-v1';

  constructor(
    private readonly baseUrl: string,
    readonly model: string,
    private readonly voices: Record<Dialect, string>,
    private readonly timeoutMs: number = CONTENT_TTS_MAX_PROVIDER_MS,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  get voice(): string {
    return `${this.voices.north}|${this.voices.central}|${this.voices.south}`;
  }

  voiceFor(dialect: Dialect): string {
    return this.voices[dialect];
  }

  async synthesize({ text, dialect, seed }: { text: string; dialect: Dialect; seed?: number }): Promise<{ wav: Uint8Array }> {
    let res: Response;
    const body: Record<string, unknown> = {
      model: this.model,
      input: text.normalize('NFC').trim(),
      voice: this.voices[dialect],
      response_format: 'wav'
    };
    if (seed !== undefined) body.seed = seed;
    try {
      res = await this.fetchImpl(`${this.baseUrl.replace(/\/+$/, '')}/audio/speech`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs)
      });
    } catch {
      throw new GatewayError(502, 'tts_unavailable', 'Không kết nối được dịch vụ đọc');
    }
    if (res.status === 429) throw new GatewayError(429, 'tts_quota_exhausted', 'Hết hạn mức đọc');
    if (!res.ok) throw new GatewayError(502, 'tts_unavailable', `Dịch vụ đọc lỗi (${res.status})`);
    const wav = new Uint8Array(await res.arrayBuffer());
    // 'RIFF' .... 'WAVE'
    if (wav.length <= 44 || String.fromCharCode(...wav.slice(0, 4)) !== 'RIFF' || String.fromCharCode(...wav.slice(8, 12)) !== 'WAVE') {
      throw new GatewayError(502, 'tts_bad_output', 'Dịch vụ đọc không trả WAV');
    }
    return { wav };
  }
}

/**
 * TTS miễn phí chạy trên máy (VieNeu-TTS v3 Turbo, Apache-2.0 — `tools/tts-local/server.py`), KHÔNG cần khóa.
 * Dùng lại máy chủ kiểu OpenAI trả WAV (`response_format: 'wav'`, 24 kHz PCM16) — không cần gói giải mã MP3.
 * Bật rõ bằng CONTENT_TTS_PROVIDER=local (nút "Tạo âm thanh") hoặc TTS_PROVIDER=local (xem spec 2026-12-25-tts-mien-phi).
 */
export class LocalTtsProvider implements TtsProvider {
  readonly name = 'vieneu-local';
  readonly promptVersion = 'local-v1';
  private readonly inner: OpenAiCompatTtsProvider;

  constructor(
    baseUrl: string,
    model: string,
    voices: Record<Dialect, string>,
    timeoutMs: number = CONTENT_TTS_MAX_PROVIDER_MS,
    fetchImpl: typeof fetch = fetch
  ) {
    this.inner = new OpenAiCompatTtsProvider(baseUrl, model, voices, timeoutMs, fetchImpl);
  }

  get model(): string {
    return this.inner.model;
  }

  get voice(): string {
    return this.inner.voice;
  }

  voiceFor(dialect: Dialect): string {
    return this.inner.voiceFor(dialect);
  }

  async synthesize(req: { text: string; dialect: Dialect; seed?: number }): Promise<{ wav: Uint8Array }> {
    try {
      return await this.inner.synthesize(req);
    } catch (error) {
      if (error instanceof GatewayError && error.code === 'tts_unavailable' && error.message === 'Không kết nối được dịch vụ đọc') {
        throw new GatewayError(502, 'tts_unavailable', 'Không kết nối được dịch vụ đọc trên máy. Hãy chạy tools/tts-local/server.py (cổng 8765) rồi thử lại');
      }
      throw error;
    }
  }
}

function createLocalTtsProvider(config: GatewayConfig): LocalTtsProvider {
  return new LocalTtsProvider(config.TTS_BASE_URL, config.TTS_MODEL, {
    north: config.TTS_VOICE_NORTH,
    central: config.TTS_VOICE_CENTRAL,
    south: config.TTS_VOICE_SOUTH
  });
}

/** TTS cho nút "Tạo âm thanh" của người soạn (CONTENT_TTS_PROVIDER), độc lập với TTS của người học */
export function createContentTtsProvider(config: GatewayConfig): TtsProvider | null {
  if (config.CONTENT_TTS_PROVIDER === 'same') return createTtsProvider(config);
  if (config.CONTENT_TTS_PROVIDER === 'local') return createLocalTtsProvider(config);
  if (config.CONTENT_TTS_PROVIDER !== 'gemini' || !config.GEMINI_API_KEY) return null;
  return new GeminiTtsProvider(config.GEMINI_API_KEY, config.GEMINI_TTS_MODEL, config.GEMINI_TTS_VOICE);
}

/**
 * TTS chỉ bật khi cấu hình RÕ RÀNG `TTS_PROVIDER=gemini` (không suy ra từ việc có khóa): máy dev có khóa Gemini,
 * nếu tự bật thì mọi lần gọi /speech/synthesize sẽ tiêu hạn mức 10 lần/ngày.
 */
export function createTtsProvider(config: GatewayConfig): TtsProvider | null {
  if (config.TTS_PROVIDER === 'local') return createLocalTtsProvider(config);
  if (config.TTS_PROVIDER === 'openai-compatible') {
    return new OpenAiCompatTtsProvider(config.TTS_BASE_URL, config.TTS_MODEL, {
      north: config.TTS_VOICE_NORTH,
      central: config.TTS_VOICE_CENTRAL,
      south: config.TTS_VOICE_SOUTH
    });
  }
  if (config.TTS_PROVIDER !== 'gemini' || !config.GEMINI_API_KEY) return null;
  return new GeminiTtsProvider(config.GEMINI_API_KEY, config.GEMINI_TTS_MODEL, config.GEMINI_TTS_VOICE);
}
