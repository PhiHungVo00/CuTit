import type { GatewayConfig } from '../src/config.js';
import { GeminiProvider } from '../src/providers/llm.js';
import { createSttProvider } from '../src/providers/stt.js';
import { createSecondListener } from '../src/services/tts/prebuild.js';

export function configureSecondListener(config: GatewayConfig, provider?: string, delayArg = '4000') {
  if (provider === undefined) return;
  if (provider !== 'gemini') throw new Error('--stt2 phải là gemini');
  const delayMs = Number(delayArg);
  if (!/^\d+$/.test(delayArg) || !Number.isSafeInteger(delayMs) || delayMs > 2_147_483_647) {
    throw new Error('--stt2-delay-ms phải là số nguyên mili giây từ 0 đến 2147483647');
  }
  if (!config.GEMINI_API_KEY) throw new Error('--stt2 gemini cần GEMINI_API_KEY trong ~/.becutit/gateway.env');
  const stt = createSttProvider(new GeminiProvider(config.GEMINI_API_KEY, config.GEMINI_MODEL, 30_000));
  return createSecondListener(stt!, delayMs);
}
