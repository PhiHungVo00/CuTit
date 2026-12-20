// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerWebSpeechFallback } from './webSpeechFallback';

type SpeechFallback = (
  text: string,
  options: { rate: number; signal: AbortSignal },
) => Promise<void>;

const { setSpeechFallback, playSpeechFallback } = vi.hoisted(() => ({
  setSpeechFallback: vi.fn<(fallback: SpeechFallback) => void>(),
  playSpeechFallback: vi.fn(),
}));

vi.mock('@vietlearning/native', () => ({ setSpeechFallback }));
vi.mock('@vietlearning/exercises/speech-fallback', () => ({ playSpeechFallback }));

const play = vi.fn<() => Promise<void>>();
const audioInstances: FakeAudio[] = [];

class FakeAudio {
  src = '';
  play = play;

  constructor() {
    audioInstances.push(this);
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  play.mockReset().mockResolvedValue(undefined);
  audioInstances.length = 0;
  vi.stubGlobal('Audio', FakeAudio);
  registerWebSpeechFallback();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('registerWebSpeechFallback', () => {
  it('unlocks audio on the first pointerdown and ignores later gestures', async () => {
    window.dispatchEvent(new Event('pointerdown'));
    expect(audioInstances).toHaveLength(1);
    expect(play).toHaveBeenCalledTimes(1);

    await Promise.resolve();
    window.dispatchEvent(new Event('pointerdown'));

    expect(play).toHaveBeenCalledTimes(1);
  });

  it('retries on click with the same audio when the first play rejects', async () => {
    play.mockRejectedValueOnce(new Error('Playback blocked'));
    window.dispatchEvent(new Event('pointerdown'));
    expect(audioInstances).toHaveLength(1);
    const [audio] = audioInstances;
    expect(audio.play).toHaveBeenCalledTimes(1);

    await Promise.resolve();
    window.dispatchEvent(new Event('click'));
    await Promise.resolve();

    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audioInstances).toEqual([audio]);
  });

  it('passes the unlocked audio, text and options to the speech fallback', async () => {
    window.dispatchEvent(new Event('pointerdown'));
    await Promise.resolve();
    const [audio] = audioInstances;
    const [[fallback]] = setSpeechFallback.mock.calls;
    const options = { rate: 0.8, signal: new AbortController().signal };

    await fallback('xin chào', options);

    expect(playSpeechFallback).toHaveBeenCalledExactlyOnceWith(audio, 'xin chào', options);
    expect(audioInstances).toHaveLength(1);
  });

  it('rejects an already aborted signal without playing the speech fallback', async () => {
    const [[fallback]] = setSpeechFallback.mock.calls;
    const controller = new AbortController();
    controller.abort();

    try {
      await expect(fallback('xin chào', { rate: 0.8, signal: controller.signal }))
        .rejects.toBe(controller.signal.reason);
      expect(playSpeechFallback).not.toHaveBeenCalled();
    } finally {
      window.dispatchEvent(new Event('click'));
      await Promise.resolve();
    }
  });
});
