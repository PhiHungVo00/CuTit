import { decodeWavPcm } from '@vietlearning/audio-dsp';

/**
 * Bộ lọc câu bịa của Whisper khi âm thanh im lặng / nhiễu nhỏ.
 * Chỉ dùng cho model khớp /whisper/i và WAV PCM đọc được.
 */

const FRAME_MS = 20;
/** Khung to nhất dưới ngưỡng này => coi như im lặng hoàn toàn */
const SILENCE_MAX_RMS = 0.003;
/** Phân vị 95 RMS khung dưới ngưỡng này => âm thanh yên tĩnh */
const QUIET_P95_RMS = 0.05;

const HALLUCINATION_PHRASES = [
  'cảm ơn các bạn đã theo dõi và hẹn gặp lại',
  'các bạn hãy đăng ký kênh để ủng hộ kênh của mình nhé',
  'hãy subscribe cho kênh la la school để không bỏ lỡ những video hấp dẫn',
  'hãy đăng ký kênh để ủng hộ kênh của mình nhé'
];

function normalize(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const HALLUCINATION_SET = new Set(HALLUCINATION_PHRASES.map(normalize));

export function isHallucinationPhrase(text: string): boolean {
  return HALLUCINATION_SET.has(normalize(text));
}

export interface WavLevels {
  /** âm thanh im lặng (khung to nhất < 0,003) */
  silent: boolean;
  /** âm thanh yên tĩnh (phân vị 95 RMS khung < 0,05) */
  quiet: boolean;
}

function hasMonoWavFormat(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 12; offset + 8 <= view.byteLength;) {
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (start + size > view.byteLength) return false;
    if (view.getUint32(offset) === 0x666d7420) { // Chunk "fmt ".
      return size >= 16 && view.getUint16(start + 2, true) === 1;
    }
    offset = start + size + (size % 2);
  }
  return false;
}

/** Chỉ kiểm tra mức âm của WAV PCM 16-bit mono đọc được. */
export function inspectWavLevels(bytes: Uint8Array): WavLevels | null {
  // Bộ giải mã PCM chỉ đọc kênh đầu.
  if (!hasMonoWavFormat(bytes)) return null;
  const decoded = decodeWavPcm(bytes);
  if (!decoded) return null;
  const { pcm, sampleRate } = decoded;
  const frameSize = Math.max(1, Math.round((sampleRate * FRAME_MS) / 1000));
  const rms: number[] = [];
  for (let start = 0; start < pcm.length; start += frameSize) {
    const end = Math.min(start + frameSize, pcm.length);
    let sum = 0;
    for (let i = start; i < end; i++) sum += pcm[i] * pcm[i];
    rms.push(Math.sqrt(sum / (end - start)));
  }
  if (rms.length === 0) return { silent: true, quiet: true };
  const sorted = [...rms].sort((a, b) => a - b);
  const maxFrameRms = sorted[sorted.length - 1];
  const p95Index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(0.95 * sorted.length) - 1));
  const p95Rms = sorted[p95Index];
  return { silent: maxFrameRms < SILENCE_MAX_RMS, quiet: p95Rms < QUIET_P95_RMS };
}
