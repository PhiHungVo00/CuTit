import { learnerStore } from '@vietlearning/state';
import type { SpeechFallback } from '@vietlearning/native';
import { audioFile, commonAudioKey, downloadedAudioKey } from './coursePlayer';

type PlaybackOptions = Parameters<SpeechFallback>[1];
let providerUnavailable: Error | undefined;

async function play(audio: HTMLAudioElement, source: string, { rate, signal }: PlaybackOptions): Promise<void> {
  signal.throwIfAborted();
  let abort: (() => void) | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      abort = () => {
        audio.pause();
        reject(signal.reason);
      };
      signal.addEventListener('abort', abort, { once: true });
      audio.onended = () => resolve();
      audio.onerror = () => reject(new Error('audio'));
      audio.src = source;
      audio.preservesPitch = true;
      audio.playbackRate = rate;
      audio.play().catch(reject);
    });
  } finally {
    if (abort) signal.removeEventListener('abort', abort);
    audio.onended = null;
    audio.onerror = null;
  }
}

export async function playGatewaySpeech(
  audio: HTMLAudioElement, text: string, options: PlaybackOptions, rememberUnavailable = true
): Promise<void> {
  if (rememberUnavailable && providerUnavailable) throw providerUnavailable;
  const [{ request, GatewayRequestError }, { SynthesizeResponseSchema }] = await Promise.all([
    import('@vietlearning/api-client'),
    import('@vietlearning/contracts/api/endpoints')
  ]);
  const { dialect, voiceId } = learnerStore.getState().preferences;
  const data = await request('/v1/speech/synthesize', {
    body: { text, voiceId, speed: 1, dialect },
    schema: SynthesizeResponseSchema,
    signal: options.signal
  }).catch((error: unknown) => {
    if (rememberUnavailable && error instanceof GatewayRequestError && error.status === 503 && error.code === 'tts_provider_not_configured') {
      providerUnavailable = error;
    }
    throw error;
  });
  await play(audio, data.audioUrl, options);
}

export async function playSpeechFallback(audio: HTMLAudioElement, text: string, options: PlaybackOptions): Promise<void> {
  const { dialect } = learnerStore.getState().preferences;
  const tried = new Set<string>();
  const tryFile = async (key?: string) => {
    options.signal.throwIfAborted();
    if (!key || tried.has(key)) return false;
    tried.add(key);
    let objectUrl: string | undefined;
    try {
      const { url, cached } = await audioFile(key);
      if (cached?.ok) objectUrl = URL.createObjectURL(await cached.blob());
      await play(audio, objectUrl ?? url, options);
      return true;
    } catch {
      options.signal.throwIfAborted();
      return false;
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
  };

  if (await tryFile(await downloadedAudioKey(text, dialect).catch(() => undefined))) return;
  if (await tryFile(await commonAudioKey(text, dialect))) return;
  if (dialect !== 'north' && await tryFile(await commonAudioKey(text, 'north'))) return;
  await playGatewaySpeech(audio, text, options);
}
