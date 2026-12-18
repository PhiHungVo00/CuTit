import { analyzeTone, decodeWavPcm, type ToneId } from '@vietlearning/audio-dsp';
import { PitchReferenceFlyweight } from '@vietlearning/content';

/** Không lưu bản thu; vùng byte sở hữu bởi lời gọi này bị xóa trên cả đường thành công và lỗi. */
export function gradeVerifiedTone(bytes: Uint8Array, target: ToneId, passed: (score: number, closest: boolean) => boolean): boolean | undefined {
  let samples: Float32Array | undefined;
  try {
    if (bytes.length > 100_000) return undefined;
    const wav = decodeWavPcm(bytes);
    samples = wav?.pcm;
    if (!wav || !samples || wav.sampleRate !== 16000) return undefined;
    if (samples.length > 3 * wav.sampleRate) return undefined;
    const result = analyzeTone({ pcm: samples, sampleRate: wav.sampleRate, target, references: PitchReferenceFlyweight.contours() });
    return result.ok && passed(result.targetScore.score, result.bestMatch === target);
  } finally {
    samples?.fill(0);
    bytes.fill(0);
  }
}
