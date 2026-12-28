import type { AudioCaptureBridge } from '@vietlearning/audio-dsp';
import { learnerStore, VOICE_CONSENT_VERSION } from '@vietlearning/state';
import type { AssessResponse } from '@vietlearning/contracts/api';
import type { RequestTokenProvider } from '@vietlearning/api-client';
import type { AuthSession } from '@vietlearning/api-client/session';
import { NO_SENTENCE_SPEECH_MS, SentenceEndpoint, type EndpointEvent } from './sentenceEndpoint';

export type SpeakStatus = 'idle' | 'starting' | 'recording' | 'sending' | 'done';
export type SpeakError = 'permission-denied' | 'no-microphone' | 'unsupported' | 'too-short' | 'no-speech' | 'network' | 'quota' | 'failed';

const MIN_SENTENCE_MS = 500;

export type AssessFn = (wav: ArrayBuffer, expectedText: string, signal: AbortSignal, getToken: RequestTokenProvider) => Promise<AssessResponse>;

/** Gửi WAV (PCM16 16 kHz) + câu mẫu lên /v1/speech/assess (A3); tải api-client/contracts lúc cần */
export async function assessOnGateway(wav: ArrayBuffer, expectedText: string, signal: AbortSignal, xp?: { run: string; slot: number }, guardVoice = Boolean(xp), getToken?: RequestTokenProvider): Promise<AssessResponse> {
  const [{ request }, { AssessResponseSchema }] = await Promise.all([import('@vietlearning/api-client'), import('@vietlearning/contracts/api/speech')]);
  const form = new FormData();
  form.append('audio', new Blob([wav], { type: 'audio/wav' }), 'sentence.wav');
  form.append('expectedText', expectedText);
  const voiceConsented = learnerStore.getState().consents.voice === true;
  if (voiceConsented) form.append('voiceConsent', String(VOICE_CONSENT_VERSION));
  if (!guardVoice) return request('/v1/speech/assess', { body: form, schema: AssessResponseSchema, signal, ...(getToken ? { getToken } : {}) });
  if (!voiceConsented) throw new DOMException('Voice consent revoked', 'AbortError');
  if (xp) {
    form.append('run', xp.run);
    form.append('slot', String(xp.slot));
  }
  const revoked = new AbortController();
  const unsubscribe = learnerStore.subscribe(s => { if (s.consents.voice !== true) revoked.abort(); });
  try {
    return await request('/v1/speech/assess', { body: form, schema: AssessResponseSchema, signal: AbortSignal.any([signal, revoked.signal]), ...(getToken ? { getToken } : {}) });
  } finally {
    unsubscribe();
  }
}

const defaultBridge = () =>
  import('@vietlearning/audio-dsp').then(({ AudioCaptureBridge, WebAudioDriver }) => new AudioCaptureBridge(new WebAudioDriver(16000, true)));

const defaultAssess: AssessFn = (wav, text, signal, getToken) => assessOnGateway(wav, text, signal, undefined, true, getToken);
type Owner = { userId: string; kind: 'guest' | 'account' };
type Attempt = {
  abort: AbortController;
  bridge: AudioCaptureBridge | null;
  auth?: AuthSession;
  owner: Owner | null;
  creatingGuest: boolean;
  guestId?: string;
  detector: SentenceEndpoint;
  seenClock: boolean;
  unclockedFrames: boolean;
  phase: 'starting' | 'recording' | 'sending' | 'done';
  text: string;
  assess: AssessFn;
  hardTimer?: number;
  idleTimer?: number;
  disposers: Array<() => void>;
};

const ownerOf = (info: Awaited<ReturnType<AuthSession['info']>>): Owner | null =>
  info ? { userId: info.userId, kind: info.kind } : null;
const sameOwner = (a: Owner | null, b: Owner | null) => a?.userId === b?.userId && a?.kind === b?.kind;
const stale = () => new DOMException('Recording is no longer current', 'AbortError');

function clearTimers(op: Attempt) {
  window.clearTimeout(op.hardTimer);
  window.clearTimeout(op.idleTimer);
}
function dispose(op: Attempt) {
  clearTimers(op);
  op.abort.abort();
  try { op.bridge?.cancel(); } catch { /* still detach all attempt listeners on platform teardown failure */ }
  op.bridge = null;
  for (const off of op.disposers.splice(0)) off();
}

export interface SentenceRecording {
  start(): Promise<void>;
  stop(): Promise<void>;
  confirmResult(): Promise<boolean>;
  cancel(): void;
}

interface RecordingOptions {
  text: string;
  maxMs: number;
  signal: AbortSignal;
  auth: AuthSession;
  authStorageKey: string;
  owner: Owner | null;
  assess?: AssessFn;
  createBridge?: () => Promise<AudioCaptureBridge>;
  onStatus(status: SpeakStatus): void;
  onLevel(level: number): void;
  onResult(result: AssessResponse): void;
  onIdle(error: SpeakError | null): void;
}

/** This recording engine is loaded only when the learner presses the mic.
 * Energy sets the end of the utterance, never its score; one exact WAV reaches existing assessment. */
export function createSentenceRecording(opts: RecordingOptions): SentenceRecording {
  const op: Attempt = {
    abort: new AbortController(), bridge: null, auth: opts.auth, owner: opts.owner, creatingGuest: false,
    detector: new SentenceEndpoint(opts.maxMs), seenClock: false, unclockedFrames: false,
    phase: 'starting', text: opts.text, assess: opts.assess ?? defaultAssess, disposers: []
  };
  const live = () => !op.abort.signal.aborted && !opts.signal.aborted;
  const cancel = () => { if (!op.abort.signal.aborted) dispose(op); };
  const outerAbort = () => cancel();
  opts.signal.addEventListener('abort', outerAbort, { once: true });
  op.disposers.push(() => opts.signal.removeEventListener('abort', outerAbort));
  if (opts.signal.aborted) cancel();

  const end = (why: SpeakError | null = null) => {
    if (!live()) return;
    cancel();
    opts.onIdle(why);
  };
  if (live()) op.disposers.push(learnerStore.subscribe(s => { if (s.consents.voice !== true) end(); }));

  const stop = async () => {
    if (!live() || op.phase !== 'recording' || !op.bridge) return;
    op.phase = 'sending'; // synchronous fence: timer, manual button and worklet cannot submit twice
    clearTimers(op);
    opts.onLevel(0);
    opts.onStatus('sending');
    try {
      if (!learnerStore.getState().consents.voice) throw stale();
      const [rec, { encodeWav }] = await Promise.all([op.bridge.finish(), import('@vietlearning/audio-dsp')]);
      if (!live()) return;
      op.bridge = null;
      const duration = rec.pcm.length / rec.sampleRate * 1000;
      if (!Number.isFinite(duration) || duration < MIN_SENTENCE_MS) {
        end('too-short');
        return;
      }
      const auth = op.auth;
      if (!auth) throw stale();
      let owner = ownerOf(await auth.info());
      if (!live()) return;
      if (!sameOwner(op.owner, owner)) throw stale();
      if (!owner) {
        // Lazy guest creation only for a valid utterance actually about to be sent.
        op.creatingGuest = true;
        try { await auth.getToken(); } finally { op.creatingGuest = false; }
        if (!live()) return;
        owner = ownerOf(await auth.info());
        if (!owner || owner.kind !== 'guest' || owner.userId !== op.guestId) throw stale();
        op.owner = owner;
      }
      const exactOwner = owner;
      const getToken: RequestTokenProvider = async rejected => {
        op.abort.signal.throwIfAborted();
        const token = await auth.getUserToken(exactOwner, rejected);
        op.abort.signal.throwIfAborted();
        return token;
      };
      if (!live() || !learnerStore.getState().consents.voice) throw stale();
      const scored = await op.assess(encodeWav(rec.pcm, rec.sampleRate), op.text, op.abort.signal, getToken);
      if (!live()) return;
      const stillOwner = ownerOf(await auth.info());
      if (!live() || !sameOwner(exactOwner, stillOwner) || !learnerStore.getState().consents.voice) throw stale();
      op.phase = 'done';
      opts.onResult(scored);
      opts.onStatus('done');
      // Keep owner/consent listeners until Next/reset/unmount, so a stale score cannot remain visible.
    } catch (err) {
      if (!live()) return;
      const { kind, code, name } = err as { kind?: string; code?: string; name?: string };
      end(name === 'AbortError' ? null : code === 'quota_exceeded' || kind === 'quota' ? 'quota'
        : kind === 'offline' || kind === 'timeout' ? 'network' : 'failed');
    }
  };

  // A first real sample can precede the async record() return. Arm timers and permit Stop
  // at that point; never restart recording after an early sample-clock endpoint.
  const beginCapture = () => {
    if (!live() || op.phase !== 'starting') return;
    op.phase = 'recording';
    opts.onStatus('recording');
    op.hardTimer = window.setTimeout(() => {
      if (!live() || op.phase !== 'recording') return;
      if (op.detector.heardActivity || (!op.seenClock && op.unclockedFrames)) void stop();
      else end('no-speech');
    }, opts.maxMs);
    op.idleTimer = window.setTimeout(() => {
      if (live() && op.phase === 'recording' && !op.detector.heardActivity &&
          (op.seenClock || !op.unclockedFrames)) end('no-speech');
    }, NO_SENTENCE_SPEECH_MS);
  };

  let began = false;
  const start = async () => {
    if (began || !live()) return;
    began = true;
    if (learnerStore.getState().consents.voice !== true) { end(); return; }
    try {
      const auth = opts.auth;
      op.disposers.push(auth.onUserChange(e => {
        if (op.creatingGuest && e.reason === 'guest' && e.userId && (!op.guestId || op.guestId === e.userId)) {
          op.guestId = e.userId;
        } else end();
      }));
      op.disposers.push(auth.onBeforeEnd(async () => end()));
      const storageChanged = (e: StorageEvent) => {
        if ((e.key !== opts.authStorageKey && e.key !== null) || op.creatingGuest) return;
        void auth.info().then(info => {
          if (live() && !sameOwner(op.owner, ownerOf(info))) end();
        }).catch(() => end());
      };
      window.addEventListener('storage', storageChanged);
      op.disposers.push(() => window.removeEventListener('storage', storageChanged));
      const current = ownerOf(await auth.info());
      if (!live()) return;
      if (!sameOwner(op.owner, current)) throw stale();
      const bridge = await (opts.createBridge ?? defaultBridge)();
      if (!live()) { bridge.cancel(); return; }
      op.bridge = bridge;
      let n = 0;
      const accept = (event: EndpointEvent) => {
        if (!live() || event === 'none' || op.phase !== 'recording') return;
        if (event === 'no-speech') end('no-speech');
        else void stop();
      };
      await bridge.record((rms, audioMs) => {
        if (!live() || (op.phase !== 'recording' && op.phase !== 'starting')) return;
        beginCapture();
        if (++n % 8 === 0) opts.onLevel(Math.min(1, rms * 6));
        if (audioMs !== undefined && Number.isFinite(audioMs) && audioMs > 0) {
          op.seenClock = true;
          accept(op.detector.push(rms, audioMs));
        } else op.unclockedFrames = true;
      });
      beginCapture();
    } catch (err) {
      if (!live()) return;
      const { code, name } = err as { code?: string; name?: string };
      end(name === 'AbortError' ? null : code === 'permission-denied' || code === 'no-microphone' || code === 'unsupported' ? code : 'failed');
    }
  };

  // Next is local progress, but the exact assessed owner must still be current when the feedback is consumed.
  const confirmResult = async () => {
    if (!live() || op.phase !== 'done' || !op.auth || !op.owner || learnerStore.getState().consents.voice !== true) return false;
    try {
      const current = ownerOf(await op.auth.info());
      if (!live()) return false;
      if (!sameOwner(op.owner, current) || learnerStore.getState().consents.voice !== true) {
        end();
        return false;
      }
      return true;
    } catch {
      end('failed');
      return false;
    }
  };
  return { start, stop, confirmResult, cancel };
}
