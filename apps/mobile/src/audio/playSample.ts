import { isRemoteAudioUrl } from '../networkUrls';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { GatewayRequestError, gatewayBaseUrl, request } from '@vietlearning/api-client';
import { SynthesizeResponseSchema } from '@vietlearning/contracts/api/endpoints';
import { acquireAudio } from '@vietlearning/shared/audio/focus';
import { NativeModules } from 'react-native';
import { appAlert } from '../ui/appAlert';
import { getUiLanguage } from '../i18n';
import { getContentVersion } from '../content/source';
import { session } from '../auth/session';

export type Dialect = 'north' | 'central' | 'south';

type Options = {
  dialect?: Dialect;
  pack?: string;
  slow?: boolean;
  baseRate?: number;
  /** Ngôn ngữ đọc cho TTS (mặc định tiếng Việt). */
  lang?: 'vi-VN' | 'en-US';
  /** Màn tự báo tại chỗ khi không phát được, thay cho hộp báo chung. */
  onUnavailable?: () => void;
};

export type PlaybackState = 'idle' | 'preparing' | 'playing' | 'paused';

export type PlaybackPosition = {
  positionMs: number;
  durationMs: number;
  state: PlaybackState;
};

type Playback = {
  stop(): Promise<void>;
  play(url: string, rate: number): Promise<void>;
  speak(text: string, rate: number): Promise<void>;
  speakWithLang?(text: string, rate: number, lang: string): Promise<void>;
  pause?(): Promise<boolean>;
  resume?(): Promise<boolean>;
  seek?(positionMs: number): Promise<number | null>;
  getPosition?(): Promise<PlaybackPosition | null>;
};

const getNative = (): Playback | undefined =>
  NativeModules.CuTitPlayback as Playback | undefined;
const preferenceKey = 'cutit_rn_speech_preferences';
export const speechVoices = {
  north: [
    { id: 'vi-VN-Standard-A', name: 'Giọng Nữ Bắc (Hà Nội)' },
    { id: 'vi-VN-Standard-B', name: 'Giọng Nam Bắc (Hà Nội)' },
  ],
  central: [{ id: 'vi-VN-Standard-D', name: 'Giọng Nữ Trung (Huế)' }],
  south: [{ id: 'vi-VN-Standard-C', name: 'Giọng Nữ Nam (Sài Gòn)' }],
};

export interface SpeechPreferences {
  dialect: Dialect;
  speed: number;
  voiceId: string;
}

let preference: Promise<SpeechPreferences> | undefined;
let cachedPreferences: SpeechPreferences | undefined;
let preferenceWrites: Promise<void> = Promise.resolve();
const speechChangeListeners = new Set<() => void>();
const defaults: SpeechPreferences = { dialect: 'north', speed: 1, voiceId: speechVoices.north[0].id };
let active: AbortController | undefined;
const packs = new Map<string, Promise<Record<string, string>>>();
let packVersion: number | undefined;
let providerUnavailable: Error | undefined;
let releaseAudio: (() => void) | undefined;
let remoteSequence = 0;
let activeRemoteId = 0;
let focusEpoch = 0;
const keyPattern = /^[a-f0-9]{64}$/;
const packPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

function sanitizeSpeechPreferences(raw: unknown): SpeechPreferences {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults;
  const input = raw as Record<string, unknown>;
  const dialect: Dialect =
    input.dialect === 'central' || input.dialect === 'south' ? input.dialect : 'north';
  const speed =
    typeof input.speed === 'number' && Number.isFinite(input.speed)
      ? Math.max(0.5, Math.min(2.0, input.speed))
      : defaults.speed;
  const allowedVoices = speechVoices[dialect];
  const voiceId =
    typeof input.voiceId === 'string' && allowedVoices.some(v => v.id === input.voiceId)
      ? input.voiceId
      : allowedVoices[0].id;
  return { dialect, speed, voiceId };
}

export function subscribeSpeechPreferences(listener: () => void) {
  speechChangeListeners.add(listener);
  return () => {
    speechChangeListeners.delete(listener);
  };
}

export function getCachedSpeechPreferences(): SpeechPreferences {
  return cachedPreferences ?? defaults;
}

export function getSpeechPreferences(): Promise<SpeechPreferences> {
  preference ??= AsyncStorage.getItem(preferenceKey).then(value => {
    const resolved = value ? sanitizeSpeechPreferences(JSON.parse(value)) : defaults;
    cachedPreferences = resolved;
    return resolved;
  }).catch(() => {
    cachedPreferences = defaults;
    return defaults;
  });
  return preference;
}

export function setSpeechPreferences(value: SpeechPreferences, notifySync = true): void {
  cachedPreferences = value;
  preference = Promise.resolve(value);
  const write = AsyncStorage.setItem(preferenceKey, JSON.stringify(value));
  preferenceWrites = Promise.allSettled([preferenceWrites, write]).then(() => undefined);
  if (notifySync) {
    for (const listener of speechChangeListeners) listener();
  }
}

export async function resetSpeechPreferences(): Promise<void> {
  stopSample();
  await preference;
  cachedPreferences = defaults;
  preference = Promise.resolve(defaults);
  preferenceWrites = preferenceWrites.catch(() => undefined).then(() => AsyncStorage.removeItem(preferenceKey));
  await preferenceWrites;
}

function readPack(base: string, pack: string, dialect: Dialect, query: string): Promise<Record<string, string>> {
  if (!packPattern.test(pack) || (dialect !== 'north' && dialect !== 'central' && dialect !== 'south')) {
    return Promise.resolve({});
  }
  // Bản phát hành chỉ gắn số phiên bản cho gói unit. `chung` và `tones` là gói dùng chung mang sẵn.
  const packQuery = pack === 'chung' || pack === 'tones' ? '' : query;
  const url = `${base}/audio/packs/${pack}-${dialect}.json${packQuery}`;
  if (!isRemoteAudioUrl(url)) return Promise.resolve({});
  let pending = packs.get(url);
  if (!pending) {
    pending = (async () => {
      const timeout = new AbortController();
      const timer = setTimeout(() => timeout.abort(), 2500);
      try {
        const response = await fetch(url, { signal: timeout.signal });
        if (response.status === 404) return {};
        if (!response.ok) throw new Error('audio-pack');
        const body = await response.json();
        const items = body && typeof body === 'object' && !Array.isArray(body) ? body.items : null;
        if (!items || typeof items !== 'object' || Array.isArray(items)) return {};
        return Object.fromEntries(
          Object.entries(items)
            .filter((entry): entry is [string, string] =>
              typeof entry[1] === 'string' && keyPattern.test(entry[1]),
            )
            .map(([text, key]) => [text.normalize('NFC').trim(), key]),
        );
      } finally {
        clearTimeout(timer);
      }
    })().catch(() => {
      if (packs.get(url) === pending) packs.delete(url);
      return {};
    });
    packs.set(url, pending);
  }
  return pending;
}

function clearFocus(): void {
  focusEpoch += 1;
  releaseAudio?.();
  releaseAudio = undefined;
}

export function stopSample(): void {
  active?.abort();
  active = undefined;
  activeRemoteId = 0;
  clearFocus();
  void getNative()?.stop().catch(() => undefined);
}

export function supportsRemotePlaybackControls(): boolean {
  const playback = getNative();
  return Boolean(playback?.pause && playback?.resume && playback?.seek && playback?.getPosition);
}

export function isPlaybackInterrupted(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const message = 'message' in error ? String((error as { message?: unknown }).message ?? '') : '';
  return message === 'interrupted';
}

export async function playRemoteAudio(
  url: string,
  options?: { startAtMs?: number },
): Promise<void> {
  if (!isRemoteAudioUrl(url)) throw new Error('invalid-audio-url');
  const playback = getNative();
  if (!playback) throw new Error('playback-unavailable');
  stopSample();
  const id = ++remoteSequence;
  activeRemoteId = id;
  focusEpoch += 1;
  releaseAudio = acquireAudio('lesson-audio');
  try {
    const playing = playback.play(url, 1);
    const startAtMs = options?.startAtMs ?? 0;
    if (startAtMs > 0 && Number.isFinite(startAtMs) && playback.seek) {
      void playback.seek(startAtMs).catch(() => undefined);
    }
    await playing;
  } finally {
    if (activeRemoteId === id) {
      activeRemoteId = 0;
      clearFocus();
    }
  }
}

export async function pauseRemoteAudio(): Promise<boolean> {
  const playback = getNative();
  if (!playback?.pause) return false;
  const id = activeRemoteId;
  const epoch = focusEpoch;
  const paused = await playback.pause();
  if (paused && id !== 0 && activeRemoteId === id && focusEpoch === epoch) {
    clearFocus();
  }
  return paused;
}

export async function resumeRemoteAudio(): Promise<boolean> {
  const playback = getNative();
  if (!playback?.resume) return false;
  const id = activeRemoteId;
  if (id === 0) return false;
  focusEpoch += 1;
  const prev = releaseAudio;
  const release = acquireAudio('speech');
  releaseAudio = release;
  prev?.();
  try {
    const resumed = await playback.resume();
    if (!resumed && activeRemoteId === id && releaseAudio === release) {
      clearFocus();
    }
    return resumed;
  } catch (error) {
    if (activeRemoteId === id && releaseAudio === release) {
      clearFocus();
    }
    throw error;
  }
}

export async function seekRemoteAudio(positionMs: number): Promise<number | null> {
  const playback = getNative();
  if (!playback?.seek) return null;
  if (!Number.isFinite(positionMs)) throw new Error('invalid-position');
  return playback.seek(Math.max(0, positionMs));
}

export async function getRemoteAudioPosition(): Promise<PlaybackPosition | null> {
  const playback = getNative();
  if (!playback?.getPosition) return null;
  return playback.getPosition();
}

export async function playSample(input: string | readonly string[], options: Options = {}): Promise<void> {
  stopSample();
  const turn = new AbortController();
  active = turn;
  const release = acquireAudio('lesson-audio');
  releaseAudio = release;
  const live = () => !turn.signal.aborted;
  // M6 passes both chung and a visibly selected region; never substitute a different voice.
  const exactDialect = options.pack === 'chung' && options.dialect !== undefined;
  try {
    const playback = getNative();
    if (!playback) throw new Error('playback-unavailable');
    const base = gatewayBaseUrl();
    const version = getContentVersion();
    if (packVersion !== version) {
      packs.clear();
      packVersion = version;
    }
    const query = version > 0 ? `?v=${version}` : '';
    const prefs = await getSpeechPreferences();
    const dialect = options.dialect ?? prefs.dialect;
    const voiceId = dialect === prefs.dialect ? prefs.voiceId : speechVoices[dialect][0].id;
    const rate = options.slow ? 0.75 : 1;
    const speechRate = Math.max(0.3, Math.min(2.5, prefs.speed * (options.baseRate ?? 0.85) * rate));
    for (const value of typeof input === 'string' ? [input] : input) {
      if (!live()) return;
      const text = value.normalize('NFC').trim();
      if (!text) continue;
      const tried = new Set<string>();
      const playPack = async (pack: string, voice: Dialect, speed: number) => {
        const items = await readPack(base, pack, voice, query);
        const key = Object.hasOwn(items, text) ? items[text] : undefined;
        if (!live() || !key || tried.has(key)) return false;
        tried.add(key);
        return playback.play(`${base}/audio/${key}.wav`, speed).then(() => true, () => false);
      };

      if (options.lang && options.lang !== 'vi-VN') {
        if (!playback.speakWithLang) throw new Error('lang-tts-unavailable');
        await playback.speakWithLang(text, speechRate, options.lang);
        continue;
      }
      // Bài học ưu tiên bản thu đúng miền trong unit, rồi gói chung đúng miền.
      // M6 có nhãn miền cụ thể nên không được phát giọng máy hoặc miền khác thay thế.
      if (options.pack && await playPack(options.pack, dialect, rate)) continue;
      if (!live()) return;
      if (options.pack && packPattern.test(options.pack) && options.pack !== 'chung' && await playPack('chung', dialect, speechRate)) continue;
      if (!live()) return;
      if (exactDialect) throw new Error('regional-audio-unavailable');
      // Văn bản không có nhãn miền cụ thể vẫn có thể dùng giọng đọc chung của thiết bị.
      if (await playback.speak(text, speechRate).then(() => true, () => false)) continue;
      if (!live()) return;
      if (!options.pack) {
        const prefix = `${base}/audio/packs/`;
        const suffix = `-${dialect}.json${query}`;
        let playedLoaded = false;
        for (const [url, pending] of packs) {
          if (!url.startsWith(prefix) || !url.endsWith(suffix) || url === `${prefix}chung${suffix}`) continue;
          const items = await pending;
          const key = Object.hasOwn(items, text) ? items[text] : undefined;
          if (!live()) return;
          if (!key || tried.has(key)) continue;
          tried.add(key);
          if (await playback.play(`${base}/audio/${key}.wav`, speechRate).then(() => true, () => false)) {
            playedLoaded = true;
            break;
          }
        }
        if (playedLoaded) continue;
        if (!live()) return;
      }
      if ((!options.pack || !packPattern.test(options.pack)) && await playPack('chung', dialect, speechRate)) continue;
      if (dialect !== 'north' && await playPack('chung', 'north', speechRate)) continue;
      if (!live()) return;
      if (providerUnavailable) throw providerUnavailable;

      const owner = (await session.info()) ?? ((await session.getToken()) && (await session.info()));
      if (!owner || !live()) return;
      let remaining = text;
      while (remaining && live()) {
        const boundary = remaining.length > 500 ? remaining.lastIndexOf(' ', 500) : -1;
        const length = boundary > 0 ? boundary : Math.min(500, remaining.length);
        const response = await request('/v1/speech/synthesize', {
          body: { text: remaining.slice(0, length), dialect, voiceId, speed: 1 },
          schema: SynthesizeResponseSchema,
          signal: turn.signal,
          getToken: rejected => session.getUserToken(owner, rejected),
        }).catch((error: unknown) => {
          if (
            error instanceof GatewayRequestError &&
            error.status === 503 &&
            error.code === 'tts_provider_not_configured'
          ) {
            providerUnavailable = error;
          }
          throw error;
        });
        if (live()) {
          if (!isRemoteAudioUrl(response.audioUrl)) throw new Error('invalid-audio-url');
          await playback.play(response.audioUrl, speechRate);
        }
        remaining = remaining.slice(length).trimStart();
      }
    }
  } catch {
    if (live() && options.onUnavailable) {
      options.onUnavailable();
    } else if (live()) {
      const en = getUiLanguage() === 'en';
      if (exactDialect) {
        appAlert(
          en ? 'Regional audio unavailable' : 'Chưa có mẫu giọng miền này',
          en ? 'The matching regional audio is unavailable. Please try again later.' : 'Chưa phát được mẫu âm thanh đúng miền. Hãy thử lại sau.',
        );
      } else {
        appAlert(
          en ? 'Could not play audio' : 'Chưa phát được âm thanh',
          en ? 'Try again or check Vietnamese voices on this device.' : 'Hãy thử lại hoặc kiểm tra giọng tiếng Việt trên thiết bị.',
        );
      }
    }
  } finally {
    if (active === turn) {
      active = undefined;
      releaseAudio = undefined;
      release();
    }
  }
}
