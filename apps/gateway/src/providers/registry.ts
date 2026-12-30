import { AsyncLocalStorage } from 'node:async_hooks';
import type { GatewayConfig } from '../config.js';
import { CircuitBreaker, FallbackLlmProvider, FallbackSttProvider, type ChainLog, type ChainOptions } from './chain.js';
import { GeminiProvider, type LlmProvider } from './llm.js';
import { OpenAiCompatLlmProvider, OpenAiCompatSttClient, type JsonMode } from './openaiCompat.js';
import { GeminiTranscribeProvider } from './geminiTranscribe.js';
import { createSttProvider, type SttProvider } from './stt.js';

/**
 * Dựng chuỗi dự phòng LLM / vision / STT từ biến môi trường (Nguyên tắc 2, 4): mã nghiệp vụ chỉ thấy
 * LlmProvider / SttProvider, đổi hoặc thêm nhà cung cấp = sửa biến môi trường, không sửa code.
 *
 * Cú pháp mỗi mục: `nhà_cung_cấp` hoặc `nhà_cung_cấp:model` (model được chứa `/` và `:`, vd. `openrouter:google/gemma-3-27b-it:free`).
 *  - `gemini[:model]`  — dùng GEMINI_API_KEY (+ GEMINI_MODEL nếu không ghi model).
 *  - `openrouter`, `groq`, `nous`, `cloudflare` — có sẵn URL gốc; khóa ở `<TÊN>_API_KEY` (cloudflare: CLOUDFLARE_API_KEY +
 *    CLOUDFLARE_ACCOUNT_ID). Ghi đè URL bằng `<TÊN>_BASE_URL`.
 *  - tên bất kỳ khác (vd. `together`) — bắt buộc `<TÊN>_BASE_URL` và `<TÊN>_API_KEY`.
 *  - `<TÊN>_JSON_MODE` = json_schema | json_object (mặc định) | none: cách yêu cầu đầu ra JSON.
 * Mục thiếu khóa/URL bị BỎ QUA kèm cảnh báo (cùng một tệp env dùng chung nhiều máy), chuỗi rỗng => null (bộ giả lập).
 */

interface Preset {
  baseUrl?: string;
  keyEnv: string[];
  /** nhà cung cấp tự cấu hình URL từ biến khác */
  buildUrl?: (env: Record<string, string>) => string | undefined;
}

const PRESETS: Record<string, Preset> = {
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', keyEnv: ['OPENROUTER_API_KEY'] },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', keyEnv: ['GROQ_API_KEY'] },
  nous: { baseUrl: 'https://inference-api.nousresearch.com/v1', keyEnv: ['NOUS_API_KEY'] },
  cloudflare: {
    keyEnv: ['CLOUDFLARE_API_KEY', 'CLOUDFLARE_API_TOKEN'],
    buildUrl: (env) => (env.CLOUDFLARE_ACCOUNT_ID ? `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID)}/ai/v1` : undefined)
  }
};

export interface ChainEntry {
  provider: string;
  model?: string;
  /** chuỗi gốc, dùng làm nhãn nguồn (vd. "groq:whisper-large-v3-turbo") */
  id: string;
}

/** `a,b:model:free` -> các mục; tách ở dấu `:` ĐẦU TIÊN (phần còn lại là model, có thể chứa `/` và `:`) */
export function parseChain(spec: string | undefined): ChainEntry[] {
  if (!spec) return [];
  return spec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((id) => {
      const i = id.indexOf(':');
      return i < 0 ? { provider: id.toLowerCase(), id } : { provider: id.slice(0, i).toLowerCase(), model: id.slice(i + 1), id };
    });
}

const envName = (provider: string) => provider.toUpperCase().replace(/[^A-Z0-9]+/g, '_');

interface Endpoint {
  baseUrl: string;
  apiKey: string;
  jsonMode: JsonMode;
}

function resolveEndpoint(provider: string, env: Record<string, string>): Endpoint | string {
  const preset = PRESETS[provider];
  const prefix = envName(provider);
  const apiKey = preset ? preset.keyEnv.map((k) => env[k]).find(Boolean) : env[`${prefix}_API_KEY`];
  if (!apiKey) return `thiếu ${preset ? preset.keyEnv[0] : `${prefix}_API_KEY`}`;
  const baseUrl = env[`${prefix}_BASE_URL`] ?? preset?.baseUrl ?? preset?.buildUrl?.(env);
  if (!baseUrl) return `thiếu ${preset?.buildUrl ? 'CLOUDFLARE_ACCOUNT_ID' : `${prefix}_BASE_URL`}`;
  if (!/^https?:\/\//.test(baseUrl)) return `${prefix}_BASE_URL không phải URL http(s)`;
  const jm = env[`${prefix}_JSON_MODE`];
  const jsonMode: JsonMode = jm === 'json_schema' || jm === 'none' ? jm : 'json_object';
  return { baseUrl, apiKey, jsonMode };
}

/** Gemma 4 trên Workers AI mặc định suy nghĩ trước khi trả lời: đo 23/12/2026 mất 6,7–11,1 giây, tắt đi còn 1,2–1,8 giây */
const extraBody = (e: ChainEntry): Record<string, unknown> | undefined =>
  e.provider === 'cloudflare' && e.model && /gemma-4/i.test(e.model) ? { chat_template_kwargs: { enable_thinking: false } } : undefined;

export interface AiProviders {
  llm: LlmProvider | null;
  vision: LlmProvider | null;
  stt: SttProvider | null;
  /** Chuỗi STT thứ hai cho app đã đồng ý phiên bản 4 (STT_CHAIN_CONSENT4); null khi không đặt. Dùng chung ngắt mạch với stt. */
  sttConsent4: SttProvider | null;
  breaker: CircuitBreaker;
  /** Chuỗi riêng cho nhập nội dung qua AI (Task 15): cùng nguồn LLM_CHAIN, ngân sách dài và ngắt mạch riêng; null khi tắt */
  contentImport: LlmProvider | null;
  /** các mục bị bỏ qua và lý do (đã ghi log); để test/kiểm tra khởi động */
  skipped: string[];
}

export interface RegistryDeps {
  log?: ChainLog;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

/** Mặc định (không đặt biến chuỗi): "gemini" khi có khóa — giữ hành vi trước khi có chuỗi dự phòng */
const defaultSpec = (config: GatewayConfig) => (config.GEMINI_API_KEY ? 'gemini' : undefined);

/**
 * Mặc định của VISION_CHAIN: Gemini rồi các nguồn MIỄN PHÍ có khóa (Gemini hay 503/timeout nên ảnh/video cần dự phòng; đã thử thật 11/2026,
 * xem docs/van-hanh/AI-CHUOI-DU-PHONG.md). Chỉ thêm nguồn khi có khóa tương ứng để không sinh cảnh báo thừa.
 */
export const VISION_DEFAULT_GROQ = 'groq:qwen/qwen3.8-27b';
export const VISION_DEFAULT_OPENROUTER = ['openrouter:google/gemma-4-31b-it:free', 'openrouter:nvidia/nemotron-3.5-super-vl:free'];
function defaultVisionSpec(config: GatewayConfig): string | undefined {
  const parts: string[] = [];
  if (config.GEMINI_API_KEY) parts.push('gemini');
  if (config.aiEnv.GROQ_API_KEY) parts.push(VISION_DEFAULT_GROQ);
  if (config.aiEnv.OPENROUTER_API_KEY) parts.push(...VISION_DEFAULT_OPENROUTER);
  return parts.length ? parts.join(',') : undefined;
}

/** Known STT models and destinations disclosed by voice v4; never silently
 * drop a misconfigured primary or change the provider order. Unknown future
 * models/destinations require separate review rather than broad consent. */
function approvedModernVoiceChain(config: GatewayConfig, env: Record<string, string>): boolean {
  const entries = parseChain(config.STT_CHAIN_CONSENT4);
  if (!entries.length || entries[0].provider !== 'gemini' || !config.GEMINI_API_KEY) return false;
  let fallback = false;
  const ids = new Set<string>();
  for (const e of entries) {
    const model = e.provider === 'gemini' ? e.model ?? config.GEMINI_MODEL : e.model;
    const id = e.provider + ':' + model;
    if (ids.has(id)) return false;
    ids.add(id);
    if (e.provider === 'gemini') {
      if (fallback || !model || !['gemini-transcribe-1', 'gemini-3.5-flash-lite'].includes(model)) return false;
    } else if (e.provider === 'groq') {
      fallback = true;
      if (!model || !['whisper-large-v3', 'whisper-large-v3-turbo'].includes(model)) return false;
      const endpoint = resolveEndpoint('groq', env);
      if (typeof endpoint === 'string') return false;
      try {
        const url = new URL(endpoint.baseUrl);
        if (url.origin !== 'https://api.groq.com' || url.pathname.replace(/\/+$/, '') !== '/openai/v1' ||
            url.username || url.password || url.search || url.hash) return false;
      } catch { return false; }
    } else return false;
  }
  return true;
}

export function createAiProviders(config: GatewayConfig, deps: RegistryDeps = {}): AiProviders {
  const env: Record<string, string> = { ...config.aiEnv };
  if (config.GEMINI_API_KEY) env.GEMINI_API_KEY = config.GEMINI_API_KEY;
  const skipped: string[] = [];
  const breaker = new CircuitBreaker({
    openMs: config.AI_BREAKER_MS,
    failureThreshold: config.AI_BREAKER_FAILURES,
    transientOpenMs: config.AI_BREAKER_TRANSIENT_MS,
    now: deps.now
  });
  const chainOpts: ChainOptions = { breaker, budgetMs: config.LLM_CHAIN_BUDGET_MS, reserveMs: config.AI_CHAIN_RESERVE_MS, now: deps.now, log: deps.log };
  const skip = (capability: string, e: ChainEntry, why: string) => {
    // Nhập AI dựng lại đúng danh sách LLM_CHAIN đã báo ở 'llm', không báo trùng.
    if (capability === 'content-import') return;
    skipped.push(`${capability}:${e.id} (${why})`);
    deps.log?.warn({ capability, source: e.id, why }, 'AI chain entry skipped');
  };

  const gemini = (e: ChainEntry, timeoutMs = config.LLM_TIMEOUT_MS): GeminiProvider | null => (config.GEMINI_API_KEY ? new GeminiProvider(config.GEMINI_API_KEY, e.model ?? config.GEMINI_MODEL, timeoutMs, deps.fetchImpl) : null);

  const buildLlm = (capability: 'llm' | 'vision' | 'content-import', spec: string | undefined, timeoutMs = config.LLM_TIMEOUT_MS, opts = chainOpts): LlmProvider | null => {
    const sources: { id: string; provider: LlmProvider }[] = [];
    for (const e of parseChain(spec)) {
      if (e.provider === 'gemini') {
        const g = gemini(e, timeoutMs);
        if (!g) skip(capability, e, 'thiếu GEMINI_API_KEY');
        else sources.push({ id: `gemini:${e.model ?? config.GEMINI_MODEL}`, provider: g });
        continue;
      }
      if (!e.model) {
        skip(capability, e, 'thiếu model (dạng nhà_cung_cấp:model)');
        continue;
      }
      const ep = resolveEndpoint(e.provider, env);
      if (typeof ep === 'string') {
        skip(capability, e, ep);
        continue;
      }
      sources.push({
        id: e.id,
        provider: new OpenAiCompatLlmProvider(
          { name: e.id, baseUrl: ep.baseUrl, apiKey: ep.apiKey, model: e.model, timeoutMs, jsonMode: ep.jsonMode, vision: capability === 'vision', extraBody: extraBody(e) },
          deps.fetchImpl
        )
      });
    }
    return sources.length ? new FallbackLlmProvider(capability, sources, opts) : null;
  };

  const buildStt = (spec: string | undefined, opts = chainOpts, fetchImpl = deps.fetchImpl): SttProvider | null => {
    const sources: { id: string; provider: SttProvider }[] = [];
    const languageCode = config.STT_LANGUAGE === 'vi' ? 'vi-VN' : config.STT_LANGUAGE;
    for (const e of parseChain(spec)) {
      if (e.provider === 'gemini') {
        if (e.model && /transcribe/i.test(e.model)) {
          if (!config.GEMINI_API_KEY) {
            skip('stt', e, 'thiếu GEMINI_API_KEY');
            continue;
          }
          const p = new GeminiTranscribeProvider(config.GEMINI_API_KEY, e.model, languageCode, config.LLM_TIMEOUT_MS, fetchImpl);
          sources.push({ id: `gemini-stt:${e.model}`, provider: p });
          continue;
        }
        const g = config.GEMINI_API_KEY ? new GeminiProvider(config.GEMINI_API_KEY, e.model ?? config.GEMINI_MODEL, config.LLM_TIMEOUT_MS, fetchImpl) : null;
        if (!g) skip('stt', e, 'thiếu GEMINI_API_KEY');
        else {
          const p = createSttProvider(g);
          if (p) sources.push({ id: `gemini-stt:${e.model ?? config.GEMINI_MODEL}`, provider: p });
        }
        continue;
      }
      if (!e.model) {
        skip('stt', e, 'thiếu model (vd. groq:whisper-large-v3-turbo)');
        continue;
      }
      const ep = resolveEndpoint(e.provider, env);
      if (typeof ep === 'string') {
        skip('stt', e, ep);
        continue;
      }
      sources.push({
        id: e.id,
        provider: new OpenAiCompatSttClient({ name: e.id, baseUrl: ep.baseUrl, apiKey: ep.apiKey, model: e.model, language: config.STT_LANGUAGE, timeoutMs: config.LLM_TIMEOUT_MS }, fetchImpl)
      });
    }
    return sources.length ? new FallbackSttProvider(sources, opts) : null;
  };

  const normalVoice4 = config.STT_CHAIN_CONSENT4 ? buildStt(config.STT_CHAIN_CONSENT4) : null;
  // Separate request-local guard for the modern adapter's exact network boundary.
  // This also covers a future internal retry and stops redirects from sending
  // audio or credentials anywhere outside the disclosed endpoints.
  const voiceDispatch = new AsyncLocalStorage<{ beforeDispatch: () => Promise<void>; denied?: unknown }>();
  const guardedVoiceFetch: typeof fetch = async (input, init) => {
    const proof = voiceDispatch.getStore();
    if (!proof) throw new Error('Missing modern voice authorization');
    if (proof.denied) throw proof.denied;
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const approved = !url.username && !url.password && !url.search && !url.hash && (
      (url.origin === 'https://generativelanguage.googleapis.com' && (url.pathname === '/v1beta/interactions' ||
       url.pathname === '/v1beta/models/gemini-3.5-flash-lite:generateContent')) ||
      (url.origin === 'https://api.groq.com' && url.pathname === '/openai/v1/audio/transcriptions'));
    if (!approved) throw new Error('Undisclosed modern voice endpoint');
    try { await proof.beforeDispatch(); }
    catch (error) { proof.denied = error; throw error; }
    return (deps.fetchImpl ?? fetch)(input, { ...init, redirect: 'error' });
  };
  const modernVoice4 = normalVoice4 && approvedModernVoiceChain(config, env) ? buildStt(config.STT_CHAIN_CONSENT4, {
    ...chainOpts, disclosedVoiceV4: true, modernVoiceAuthorityError: () => voiceDispatch.getStore()?.denied,
    // Legacy and assess breakers may be opened by errors not covered by the
    // modern disclosure. Never inherit that unknown reason.
    breaker: new CircuitBreaker({openMs: config.AI_BREAKER_MS, failureThreshold: config.AI_BREAKER_FAILURES,
      transientOpenMs: config.AI_BREAKER_TRANSIENT_MS, now: deps.now}),
  }, guardedVoiceFetch) : null;
  const voice4: SttProvider | null = normalVoice4 ? {
    name: normalVoice4.name,
    transcribe: audio => normalVoice4.transcribe(audio),
    ...(modernVoice4 ? { transcribeModernV4: (audio, beforeDispatch) => {
      const context: { beforeDispatch: () => Promise<void>; denied?: unknown } = { beforeDispatch };
      return voiceDispatch.run(context, async () => {
        // Providers normalize transport errors. Recover the original exact
        // authority failure without changing generic legacy/assess behavior.
        try {
          const result = await modernVoice4.transcribe(audio);
          if (context.denied) throw context.denied;
          return result;
        } catch (error) { throw context.denied ?? error; }
      });
    } } : {}),
  } : null;

  return {
    llm: buildLlm('llm', config.LLM_CHAIN ?? defaultSpec(config)),
    vision: buildLlm('vision', config.VISION_CHAIN ?? defaultVisionSpec(config)),
    stt: buildStt(config.STT_CHAIN ?? defaultSpec(config)),
    sttConsent4: voice4,
    breaker,
    contentImport: config.CONTENT_AI_IMPORT_ENABLED
      ? buildLlm('content-import', config.LLM_CHAIN ?? defaultSpec(config), config.CONTENT_AI_IMPORT_TIMEOUT_MS, {
        ...chainOpts,
        breaker: new CircuitBreaker({ openMs: config.AI_BREAKER_MS, failureThreshold: config.AI_BREAKER_FAILURES, transientOpenMs: config.AI_BREAKER_TRANSIENT_MS, now: deps.now }),
        budgetMs: config.CONTENT_AI_IMPORT_TIMEOUT_MS,
        retryContentImport: true
      })
      : null,
    skipped
  };
}
