import { expect, it, vi } from 'vitest';
import { PcmPlayer } from './player';

it('schedules 24 kHz chunks contiguously, signals drain and cuts every queued source', async () => {
  const sources: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; onended: (() => void) | null }[] = [];
  const createBuffer = vi.fn((_channels: number, length: number, rate: number) => ({
    duration: length / rate, getChannelData: () => new Float32Array(length)
  }));
  const ctx = {
    currentTime: 3, state: 'running', destination: {},
    createBuffer, close: vi.fn(async () => {}),
    createBufferSource: () => {
      const src = { connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null };
      sources.push(src);
      return src;
    }
  };
  const player = new PcmPlayer(() => ctx as unknown as AudioContext);
  const onPlaying = vi.fn();
  player.subscribe(onPlaying);
  player.enqueue(new Float32Array(2400));
  player.enqueue(new Float32Array(240));
  expect(createBuffer.mock.calls).toEqual([[1, 2400, 24000], [1, 240, 24000]]);
  expect(sources[0].start).toHaveBeenCalledWith(3);
  expect(sources[1].start).toHaveBeenCalledWith(3.1);
  expect(onPlaying.mock.calls).toEqual([[true]]);
  sources[0].onended?.();
  sources[1].onended?.();
  expect(onPlaying.mock.calls).toEqual([[true], [false]]);

  ctx.currentTime = 4;
  player.enqueue(new Float32Array(2400));
  player.enqueue(new Float32Array(2400));
  const stale = sources[3].onended;
  player.stop();
  expect(sources[2].stop).toHaveBeenCalledOnce();
  expect(sources[3].stop).toHaveBeenCalledOnce();
  player.enqueue(new Float32Array(240));
  stale?.();
  expect(sources[4].start).toHaveBeenCalledWith(4);
  expect(onPlaying.mock.calls).toEqual([[true], [false], [true], [false], [true]]);
  player.dispose();
  expect(ctx.close).toHaveBeenCalledOnce();
});
