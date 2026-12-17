export const AUDIO_FILE_LIMIT = 5 * 1024 * 1024;
export const AUDIO_SECONDS_LIMIT = 15;

const ADMIN_RATE = 24_000;

// One canonical layout for recording, resampling, and byte-exact uploads.
function pcmHeader(pcmBytes: number, sampleRate: number): Uint8Array {
  const data = new DataView(new ArrayBuffer(44));
  data.setUint32(0, 0x52494646); // RIFF
  data.setUint32(4, pcmBytes + 36, true);
  data.setUint32(8, 0x57415645); // WAVE
  data.setUint32(12, 0x666d7420); // fmt
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true); // PCM
  data.setUint16(22, 1, true); // mono
  data.setUint32(24, sampleRate, true);
  data.setUint32(28, sampleRate * 2, true);
  data.setUint16(32, 2, true);
  data.setUint16(34, 16, true);
  data.setUint32(36, 0x64617461); // data
  data.setUint32(40, pcmBytes, true);
  return new Uint8Array(data.buffer);
}

export async function encodeWav(buffer: AudioBuffer, sampleRate = ADMIN_RATE): Promise<Blob> {
  if (buffer.duration > AUDIO_SECONDS_LIMIT) throw new Error('too_long');
  const length = Math.max(1, Math.round(buffer.duration * sampleRate));
  const context = new OfflineAudioContext(1, length, sampleRate);
  const source = context.createBuffer(1, buffer.length, buffer.sampleRate);
  const mono = source.getChannelData(0);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let i = 0; i < mono.length; i++) mono[i] += samples[i] / buffer.numberOfChannels;
  }
  const node = context.createBufferSource();
  node.buffer = source;
  node.connect(context.destination);
  node.start();
  const rendered = (await context.startRendering()).getChannelData(0);
  const data = new DataView(new ArrayBuffer(44 + rendered.length * 2));
  new Uint8Array(data.buffer).set(pcmHeader(rendered.length * 2, sampleRate));
  for (let i = 0; i < rendered.length; i++) {
    const sample = Math.max(-1, Math.min(1, rendered[i]));
    data.setInt16(44 + i * 2, sample * (sample < 0 ? 32768 : 32767), true);
  }
  return new Blob([new Uint8Array(data.buffer, data.byteOffset, data.byteLength)], { type: 'audio/wav' });
}

export async function decodeWav(input: Blob): Promise<Blob> {
  if (input.size > AUDIO_FILE_LIMIT) throw new Error('file_too_large');
  const bytes = await input.arrayBuffer();
  const pcmBytes = bytes.byteLength - 44;
  // decodeAudioData resamples to the device rate. Keep an already canonical WAV
  // byte-for-byte, but never pass through metadata, extra chunks or trailing data.
  if (pcmBytes > 0 && pcmBytes % 2 === 0) {
    const header = new Uint8Array(bytes, 0, 44);
    if (pcmHeader(pcmBytes, ADMIN_RATE).every((byte, i) => header[i] === byte)) {
      if (pcmBytes > ADMIN_RATE * 2 * AUDIO_SECONDS_LIMIT) throw new Error('too_long');
      return new Blob([bytes], { type: 'audio/wav' });
    }
  }
  const context = new AudioContext();
  try {
    const buffer = await context.decodeAudioData(bytes);
    return await encodeWav(buffer);
  } finally {
    await context.close();
  }
}
