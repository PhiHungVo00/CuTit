// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { encodeWav } from './encodeWav';

it('mixes stereo, resamples to 24 kHz and writes mono PCM16', async () => {
  const channels = [new Float32Array(48_000).fill(1), new Float32Array(48_000).fill(-0.5)];
  const mono = new Float32Array(48_000);
  const start = vi.fn();
  vi.stubGlobal('OfflineAudioContext', class {
    constructor(channels: number, frames: number, rate: number) {
      expect([channels, frames, rate]).toEqual([1, 24_000, 24_000]);
    }
    destination = {};
    createBuffer = () => ({ getChannelData: () => mono });
    createBufferSource = () => ({ connect: vi.fn(), start });
    startRendering = async () => ({ getChannelData: () => mono.filter((_, i) => i % 2 === 0) });
  });
  try {
    const blob = await encodeWav({
      duration: 1, length: 48_000, sampleRate: 48_000, numberOfChannels: 2,
      getChannelData: (index: number) => channels[index],
    } as AudioBuffer);
    const data = new DataView(await new Response(blob).arrayBuffer());
    expect(blob.type).toBe('audio/wav');
    expect(data.byteLength).toBe(48_044);
    expect(data.getUint32(0)).toBe(0x52494646);
    expect(data.getUint16(20, true)).toBe(1);
    expect(data.getUint16(22, true)).toBe(1);
    expect(data.getUint32(24, true)).toBe(24_000);
    expect(data.getUint16(34, true)).toBe(16);
    expect(data.getInt16(44, true)).toBe(8191);
    expect(start).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
