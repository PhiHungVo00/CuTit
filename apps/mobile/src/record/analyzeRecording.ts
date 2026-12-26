import { NativeModules } from 'react-native';
import { analyzeTone } from '../../../../packages/audio-dsp/src/pitch/analyze';
import { TONES, type ToneId } from '../lesson/contentData';
import type { PcmResult } from './usePcmRecorder';

const references = Object.fromEntries(TONES.map(tone => [tone.id, [...tone.contour]])) as Record<ToneId, number[]>;

export async function analyzeRecording({ path, sampleRate }: PcmResult, target: ToneId) {
  const recorder = NativeModules.CuTitRecord as { samples(path: string): Promise<number[]> };
  const samples = await recorder.samples(path);
  return analyzeTone({
    pcm: Float32Array.from(samples, sample => sample / 32768),
    sampleRate,
    target,
    references,
  });
}
