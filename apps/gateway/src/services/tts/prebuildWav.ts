import { decodeWavPcm, encodeWav, readWavInfo } from '@vietlearning/audio-dsp';

/** Ghép WAV PCM16 mono cùng tần số lấy mẫu, chèn khoảng lặng tính bằng giây. */
export function joinWavs(wavs: readonly Uint8Array[], gap: number, padding = 0): Uint8Array {
  const chunks = wavs.map((wav) => {
    const chunk = decodeWavPcm(wav);
    if (!chunk?.pcm.length || readWavInfo(wav)?.channels !== 1) throw new Error('Cần WAV PCM16 mono');
    return chunk;
  });
  const { sampleRate } = chunks[0];
  if (chunks.some((chunk) => chunk.sampleRate !== sampleRate)) throw new Error('Các vế WAV khác tần số lấy mẫu');
  const gapSamples = Math.round(gap * sampleRate);
  const padSamples = Math.round(padding * sampleRate);
  const length = chunks.reduce((sum, { pcm }) => sum + pcm.length, 0);
  const joined = new Float32Array(length + gapSamples * (chunks.length - 1) + 2 * padSamples);
  let offset = padSamples;
  for (const { pcm } of chunks) {
    joined.set(pcm, offset);
    offset += pcm.length + gapSamples;
  }
  return new Uint8Array(encodeWav(joined, sampleRate));
}
