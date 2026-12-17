// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { AUDIO_FILE_LIMIT, decodeWav, encodeWav } from './encodeWav';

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

function canonical(samples = 3) {
  const bytes = Buffer.alloc(44 + samples * 2);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(24_000, 24);
  bytes.writeUInt32LE(48_000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(samples * 2, 40);
  if (samples) bytes.writeInt16LE(-32768, 44);
  return bytes;
}

it('preserves exact canonical mono PCM16 without relying on MIME or device sample rate', async () => {
  for (const samples of [1, 3, 24_000 * 15]) {
    const bytes = canonical(samples);
    const wav = await decodeWav(new Blob([bytes], { type: 'application/octet-stream' }));
    expect(wav.type).toBe('audio/wav');
    expect(Buffer.from(await wav.arrayBuffer()).equals(bytes)).toBe(true);
  }
});

it('still enforces size and duration on canonical inputs', async () => {
  await expect(decodeWav(new Blob([canonical(24_000 * 15 + 1)]))).rejects.toThrow('too_long');
  await expect(decodeWav(new Blob([new ArrayBuffer(AUDIO_FILE_LIMIT + 1)]))).rejects.toThrow('file_too_large');
});

it('requires the normal decoder for every noncanonical header, metadata or invalid frame', async () => {
  const decode = vi.fn(async () => { throw new Error('decoder'); });
  const close = vi.fn();
  vi.stubGlobal('AudioContext', class {
    decodeAudioData = decode;
    close = close;
  });
  try {
    const good = canonical();
    const malformed = [Buffer.alloc(0), canonical(0), good.subarray(0, 43), good.subarray(0, -1),
      Buffer.concat([good, Buffer.from([0, 0])])];
    const extra = Buffer.concat([good, Buffer.from('LIST'), Buffer.alloc(4)]);
    extra.writeUInt32LE(extra.length - 8, 4);
    malformed.push(extra);
    for (let i = 0; i < 44; i++) {
      const bad = Buffer.from(good);
      bad[i] = bad[i]! ^ 1;
      malformed.push(bad);
    }
    for (const bytes of malformed) {
      await expect(decodeWav(new Blob([new Uint8Array(bytes)], { type: 'audio/wav' }))).rejects.toThrow('decoder');
    }
    expect(decode).toHaveBeenCalledTimes(malformed.length);
    expect(close).toHaveBeenCalledTimes(malformed.length);
  } finally {
    vi.unstubAllGlobals();
  }
});
