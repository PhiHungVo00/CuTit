export function websocketUrl(url: string, token: string): string {
  const endpoint = new URL(url);
  endpoint.searchParams.set('access_token', token);
  return endpoint.toString();
}

export function setupMessage(model: string, handle?: string): string {
  // Gateway returns the bare model ID and locks its full resource name in the token.
  const resource = model.startsWith('models/') ? model : `models/${model}`;
  return JSON.stringify({
    setup: { model: resource, ...(handle && { sessionResumption: { handle } }) }
  });
}

export function audioMessage(samples: Float32Array): string {
  const pcm = new DataView(new ArrayBuffer(samples.length * 2));
  let bytes = '';
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    pcm.setInt16(i * 2, sample * (sample < 0 ? 0x8000 : 0x7fff), true);
    bytes += String.fromCharCode(pcm.getUint8(i * 2), pcm.getUint8(i * 2 + 1));
  }
  return JSON.stringify({ realtimeInput: { audio: { data: btoa(bytes), mimeType: 'audio/pcm;rate=16000' } } });
}

export function videoMessage(data: string): string {
  return JSON.stringify({ realtimeInput: { video: { data, mimeType: 'image/jpeg' } } });
}

export function textMessage(text: string): string {
  return JSON.stringify({ realtimeInput: { text } });
}

/** Báo micro tạm nghỉ để Google xử lý ngay phần tiếng còn đọng; gửi tiếng lại lúc nào cũng được. */
export function audioEndMessage(): string {
  return JSON.stringify({ realtimeInput: { audioStreamEnd: true } });
}

export function decodePcm(data: string): Float32Array | null {
  try {
    const bytes = atob(data);
    if (bytes.length === 0 || bytes.length % 2 !== 0) return null;
    const pcm = new Float32Array(bytes.length / 2);
    for (let i = 0; i < pcm.length; i++) {
      const value = bytes.charCodeAt(i * 2) | (bytes.charCodeAt(i * 2 + 1) << 8);
      pcm[i] = (value >= 0x8000 ? value - 0x10000 : value) / 0x8000;
    }
    return pcm;
  } catch {
    return null;
  }
}

export interface LiveMessage {
  audio: string[];
  setupComplete?: true;
  input?: string;
  output?: string;
  interrupted?: true;
  turnComplete?: true;
  resumption?: string;
  goAway?: true;
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
}

function transcription(value: unknown): string | undefined {
  const text = record(value)?.text;
  if (typeof text === 'string' && text.length > 0) return text;
}

export async function parseLiveMessage(data: unknown): Promise<LiveMessage | null> {
  try {
    if (typeof Blob !== 'undefined' && data instanceof Blob) data = await data.text();
    if (typeof data !== 'string') return null;
    const value = record(JSON.parse(data));
    if (!value) return null;

    const content = record(value.serverContent);
    const parts = record(content?.modelTurn)?.parts;
    const resume = record(value.sessionResumptionUpdate);
    const msg: LiveMessage = { audio: [] };
    if (record(value.setupComplete)) msg.setupComplete = true;
    if (record(value.goAway)) msg.goAway = true;
    if (resume?.resumable !== false && typeof resume?.newHandle === 'string' && resume.newHandle) {
      msg.resumption = resume.newHandle;
    }
    if (content?.interrupted === true) msg.interrupted = true;
    if (content?.turnComplete === true) msg.turnComplete = true;
    const input = transcription(content?.inputTranscription);
    const output = transcription(content?.outputTranscription);
    if (input !== undefined) msg.input = input;
    if (output !== undefined) msg.output = output;
    if (Array.isArray(parts)) {
      for (const part of parts) {
        const inline = record(record(part)?.inlineData);
        if (typeof inline?.data !== 'string' || !inline.data) continue;
        if (inline.mimeType !== undefined &&
          (typeof inline.mimeType !== 'string' || !/^audio\/(pcm|l16)(?:\s*;|$)/i.test(inline.mimeType))) continue;
        msg.audio.push(inline.data);
      }
    }
    return msg.audio.length || Object.keys(msg).length > 1 ? msg : null;
  } catch {
    return null;
  }
}
