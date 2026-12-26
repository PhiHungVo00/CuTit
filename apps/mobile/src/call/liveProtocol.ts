/**
 * Giao thức Gemini Live cho React Native — cùng định dạng với
 * `apps/mfe-conversation/src/call/live/protocol.ts`.
 */
import { isLiveSocketUrl } from '../networkUrls';

export function websocketUrl(url: string, token: string): string {
  if (!isLiveSocketUrl(url)) throw new Error('invalid-live-socket-url');
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}access_token=${encodeURIComponent(token)}`;
}

export function setupMessage(model: string, handle?: string): string {
  const resource = model.startsWith('models/') ? model : `models/${model}`;
  return JSON.stringify({
    setup: { model: resource, ...(handle ? { sessionResumption: { handle } } : {}) },
  });
}

export function audioBase64Message(base64Pcm16k: string): string {
  return JSON.stringify({
    realtimeInput: { audio: { data: base64Pcm16k, mimeType: 'audio/pcm;rate=16000' } },
  });
}

export function videoBase64Message(base64Jpeg: string): string {
  return JSON.stringify({
    realtimeInput: { video: { data: base64Jpeg, mimeType: 'image/jpeg' } },
  });
}

export function textMessage(text: string): string {
  return JSON.stringify({ realtimeInput: { text } });
}

export function audioEndMessage(): string {
  return JSON.stringify({ realtimeInput: { audioStreamEnd: true } });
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
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function transcription(value: unknown): string | undefined {
  const text = record(value)?.text;
  return typeof text === 'string' && text.length > 0 ? text : undefined;
}

export async function parseLiveMessage(data: unknown): Promise<LiveMessage | null> {
  try {
    let raw = data;
    if (typeof Blob !== 'undefined' && raw instanceof Blob) raw = await raw.text();
    if (typeof raw !== 'string') return null;
    const value = record(JSON.parse(raw));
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
        if (
          inline.mimeType !== undefined &&
          (typeof inline.mimeType !== 'string' || !/^audio\/(pcm|l16)(?:\s*;|$)/i.test(inline.mimeType))
        ) {
          continue;
        }
        msg.audio.push(inline.data);
      }
    }
    return msg.audio.length || Object.keys(msg).length > 1 ? msg : null;
  } catch {
    return null;
  }
}
