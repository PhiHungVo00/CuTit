import { GatewayRequestError, request, send, type RequestOptions } from '@vietlearning/api-client';
import { CaptureError, WebAudioDriver, type CaptureErrorCode } from '@vietlearning/audio-dsp';
import {
  LiveEndResponseSchema, LiveSessionRequestSchema, LiveSessionResponseSchema,
  LiveWordsRequestSchema, LiveWordsResponseSchema
} from '@vietlearning/contracts/api';
import { grabFrame } from '@vietlearning/native';
import { PcmPlayer, type LivePlayer } from './player';
import { audioEndMessage, audioMessage, decodePcm, parseLiveMessage, setupMessage, textMessage, videoMessage, websocketUrl, type LiveMessage } from './protocol';

export type LivePhase = 'connecting' | 'listening' | 'speaking' | 'ended' | 'failed';
export type LiveEndReason = 'stop' | 'background' | 'expired' | 'time';
export type LiveError =
  | { code: 'disabled' | 'consent_required' | 'quota' | 'unavailable' | 'connection' }
  | { code: 'mic'; captureCode: CaptureErrorCode };

export interface LiveCaption {
  id: number;
  role: 'user' | 'tutor';
  text: string;
  done: boolean;
}

export interface LiveState {
  phase: LivePhase;
  captions: readonly LiveCaption[];
  micLevel: number;
  remainingSeconds: number;
  turns: number;
  reason?: LiveEndReason;
  error?: LiveError;
}

export type LivePreferences = Omit<typeof LiveSessionRequestSchema['_output'], 'video'>;
export type LiveWordsResult = typeof LiveWordsResponseSchema['_output']['newWords'] | 'error' | 'quota';
export type LoadLiveWords = (signal: AbortSignal) => Promise<LiveWordsResult>;

type LiveSchema = typeof LiveSessionResponseSchema | typeof LiveEndResponseSchema | typeof LiveWordsResponseSchema;
type HeartbeatOptions = { method: 'POST'; signal: AbortSignal; schema?: undefined };
export interface LiveRequest {
  <S extends LiveSchema>(path: string, options: RequestOptions<S>): Promise<S['_output']>;
  (path: string, options: HeartbeatOptions): Promise<void>;
}

function callGateway<S extends LiveSchema>(path: string, options: RequestOptions<S>): Promise<S['_output']>;
function callGateway(path: string, options: HeartbeatOptions): Promise<void>;
async function callGateway<S extends LiveSchema>(path: string, options: RequestOptions<S> | HeartbeatOptions) {
  const { schema, ...rest } = options;
  if (schema) return request(path, { ...rest, schema });
  await send(path, 'POST', undefined, rest.signal);
}

type LiveSocket = Pick<WebSocket, 'readyState' | 'bufferedAmount' | 'send' | 'close' | 'addEventListener'>;
type Timeout = ReturnType<typeof setTimeout>;
type Interval = ReturnType<typeof setInterval>;
type LiveClock = {
  now(): number;
  setTimeout(callback: () => void, ms: number): Timeout;
  clearTimeout(timer?: Timeout): void;
  setInterval(callback: () => void, ms: number): Interval;
  clearInterval(timer?: Interval): void;
};

export interface LiveSessionOptions {
  onState(state: LiveState): void;
  openSocket?: (url: string) => LiveSocket;
  request?: LiveRequest;
  mic?: {
    start(onLevel: (rms: number) => void, onChunk: (pcm: Float32Array) => void): Promise<void>;
    cancel(): void;
  };
  player?: LivePlayer;
  clock?: LiveClock;
  grabFrame?: (video: HTMLVideoElement) => Promise<{ base64: string }>;
  lifecycle?: { document: Pick<Document, 'hidden' | 'addEventListener'>; window: Pick<Window, 'addEventListener'> };
}

const SETUP_TIMEOUT_MS = 4000;
const VIDEO_INTERVAL_MS = 1000;
// Leave room for speech when a few JPEG frames fill the WebSocket send queue.
const VIDEO_BUFFER_LIMIT = 256 * 1024;
const MIC_LEVEL_INTERVAL_MS = 50;

interface Connection {
  socket: LiveSocket;
  listeners: AbortController;
  timeout?: Timeout;
  ready: boolean;
}

function gatewayError(error: unknown): LiveError {
  if (error instanceof GatewayRequestError) {
    if (error.code === 'live_disabled' || error.status === 404) return { code: 'disabled' };
    if (error.code === 'live_consent_required') return { code: 'consent_required' };
    if (error.status === 429 || error.kind === 'quota') return { code: 'quota' };
    if (error.kind === 'offline' || error.kind === 'timeout') return { code: 'connection' };
  }
  return { code: 'unavailable' };
}

/** One instance owns one call. Construct a fresh instance for a new call. */
export class LiveSession {
  private readonly api: LiveRequest;
  private readonly openSocket: NonNullable<LiveSessionOptions['openSocket']>;
  private readonly mic: NonNullable<LiveSessionOptions['mic']>;
  private readonly player: LivePlayer;
  private readonly clock: LiveClock;
  private readonly grabFrame: NonNullable<LiveSessionOptions['grabFrame']>;
  private readonly lifecycle: LiveSessionOptions['lifecycle'];
  private readonly lifetime = new AbortController();

  private state: LiveState = { phase: 'connecting', captions: [], micLevel: 0, remainingSeconds: 0, turns: 0 };
  private started?: Promise<void>;
  private resolveStart?: () => void;
  private allocation?: Promise<void>;
  private ending?: Promise<void>;
  private sessionId?: string;
  private credentials?: { url: string; token: string; model: string };
  private connection?: Connection;
  private handle?: string;
  private retried = false;
  private micStarted = false;
  private micReady = false;
  private muted = false;
  private lastLevelAt = -Infinity;
  private unsubscribePlayer?: () => void;

  private deadline = 0;
  private expiry?: Timeout;
  private countdown?: Interval;
  private heartbeat?: Interval;
  private beating = false;

  private video: HTMLVideoElement | null = null;
  private videoTimer?: Interval;
  private videoRevision = 0;
  private framePending = false;

  private nextCaptionId = 0;
  private activeCaptions: Partial<Record<LiveCaption['role'], number>> = {};
  private tutorResponded = false;
  private interruptedTurn = false;

  constructor(private readonly options: LiveSessionOptions) {
    this.api = options.request ?? callGateway;
    this.openSocket = options.openSocket ?? ((url) => new WebSocket(url));
    this.mic = options.mic ?? new WebAudioDriver();
    this.player = options.player ?? new PcmPlayer();
    this.clock = options.clock ?? {
      now: Date.now,
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (timer) => clearTimeout(timer),
      setInterval: (fn, ms) => setInterval(fn, ms),
      clearInterval: (timer) => clearInterval(timer)
    };
    this.grabFrame = options.grabFrame ?? grabFrame;
    this.lifecycle = options.lifecycle ?? (typeof window === 'undefined' ? undefined : { window, document });
  }

  /** Resolves after setup and microphone start, or when the call ends during startup. */
  start({ video, prefs }: { video: boolean; prefs: LivePreferences }): Promise<void> {
    if (this.ending) return this.ending;
    if (this.started) return this.started;
    const started = this.started = new Promise<void>((resolve) => { this.resolveStart = resolve; });
    const signal = this.lifetime.signal;
    this.lifecycle?.window.addEventListener('pagehide', () => void this.finish('background'), { signal });
    this.lifecycle?.document.addEventListener('visibilitychange', () => {
      if (this.lifecycle?.document.hidden) void this.finish('background');
    }, { signal });
    this.update({ phase: 'connecting' });
    if (signal.aborted) return started;
    if (this.lifecycle?.document.hidden) {
      void this.finish('background');
      return started;
    }

    this.unsubscribePlayer = this.player.subscribe((playing) => {
      if (this.connection?.ready && this.micReady && !signal.aborted) {
        this.update({ phase: playing ? 'speaking' : 'listening' });
      }
    });
    try {
      this.player.prepare?.();
      this.allocation = this.allocate({ ...prefs, video });
    } catch {
      void this.finish('stop', { code: 'connection' });
    }
    return started;
  }

  private async allocate(body: typeof LiveSessionRequestSchema['_output']): Promise<void> {
    let result;
    try {
      // A late allocation still needs to be returned, so stop does not abort this request.
      result = await this.api('/v1/live/session', { method: 'POST', body, schema: LiveSessionResponseSchema });
    } catch (error) {
      void this.finish('stop', gatewayError(error));
      return;
    }
    this.sessionId = result.sessionId;
    if (this.lifetime.signal.aborted) return;

    const now = this.clock.now();
    this.deadline = Math.min(now + result.maxSeconds * 1000, Date.parse(result.expiresAt));
    if (this.deadline <= now) {
      void this.finish('time');
      return;
    }
    this.credentials = { url: result.url, token: result.token, model: result.model };
    this.expiry = this.clock.setTimeout(() => void this.finish('time'), this.deadline - now);
    this.countdown = this.clock.setInterval(() => this.tick(), 1000);
    this.heartbeat = this.clock.setInterval(() => void this.beat(result.sessionId), result.heartbeatSeconds * 1000);
    this.tick();
    if (!this.lifetime.signal.aborted) this.connect();
  }

  private tick(): void {
    const remainingSeconds = Math.max(0, Math.ceil((this.deadline - this.clock.now()) / 1000));
    if (remainingSeconds === 0) void this.finish('time');
    else if (remainingSeconds !== this.state.remainingSeconds) this.update({ remainingSeconds });
  }

  private async beat(id: string): Promise<void> {
    if (this.beating || this.lifetime.signal.aborted) return;
    this.beating = true;
    try {
      await this.api(`/v1/live/session/${id}/heartbeat`, { method: 'POST', signal: this.lifetime.signal });
    } catch (error) {
      if (error instanceof GatewayRequestError && error.status === 404) void this.finish('expired');
    } finally {
      this.beating = false;
    }
  }

  private connect(handle?: string): void {
    const credentials = this.credentials;
    if (!credentials) return;
    try {
      const socket = this.openSocket(websocketUrl(credentials.url, credentials.token));
      const listeners = new AbortController();
      const signal = listeners.signal;
      const connection: Connection = { socket, listeners, ready: false };
      this.connection = connection;
      connection.timeout = this.clock.setTimeout(() => this.disconnected(connection), SETUP_TIMEOUT_MS);

      // A Blob may decode asynchronously. Keep incoming messages in wire order.
      let incoming = Promise.resolve();
      socket.addEventListener('open', () => {
        this.send(connection, setupMessage(credentials.model, handle), true);
      }, { signal });
      socket.addEventListener('message', (event) => {
        incoming = incoming.then(async () => {
          if (this.connection !== connection) return;
          const message = await parseLiveMessage(event.data);
          if (message && this.connection === connection) this.receive(connection, message);
        }).catch(() => this.disconnected(connection));
      }, { signal });
      const lost = () => { void incoming.then(() => this.disconnected(connection)); };
      socket.addEventListener('close', lost, { signal });
      socket.addEventListener('error', lost, { signal });
    } catch {
      void this.finish('stop', { code: 'connection' });
    }
  }

  private closeSocket(): void {
    const connection = this.connection;
    this.connection = undefined;
    if (!connection) return;
    this.clock.clearTimeout(connection.timeout);
    connection.listeners.abort();
    connection.socket.close();
  }

  private disconnected(connection: Connection): void {
    if (this.connection !== connection || this.lifetime.signal.aborted) return;
    if (this.retried || !this.handle) {
      void this.finish('stop', { code: 'connection' });
      return;
    }
    this.retried = true;
    this.closeSocket();
    this.player.stop();
    this.update({ phase: 'connecting', micLevel: 0 });
    if (!this.lifetime.signal.aborted) this.connect(this.handle);
  }

  private async startMic(): Promise<void> {
    if (this.micStarted || this.lifetime.signal.aborted) return;
    this.micStarted = true;
    try {
      await this.mic.start((rms) => {
        const now = this.clock.now();
        if (this.muted || !this.connection?.ready || now - this.lastLevelAt < MIC_LEVEL_INTERVAL_MS) return;
        this.lastLevelAt = now;
        this.update({ micLevel: rms });
      }, (pcm) => {
        const connection = this.connection;
        if (connection?.ready && !this.muted) this.send(connection, audioMessage(pcm));
      });
      if (this.lifetime.signal.aborted) return;
      this.micReady = true;
      if (this.connection?.ready) this.update({ phase: 'listening' });
      this.resolveStart?.();
      this.resolveStart = undefined;
    } catch (error) {
      void this.finish('stop', {
        code: 'mic', captureCode: error instanceof CaptureError ? error.code : 'failed'
      });
    }
  }

  private receive(connection: Connection, message: LiveMessage): void {
    if (message.resumption !== undefined) this.handle = message.resumption;
    if (message.setupComplete && !connection.ready) {
      this.clock.clearTimeout(connection.timeout);
      connection.ready = true;
      if (this.micReady) this.update({ phase: 'listening' });
      else void this.startMic();
    }
    if (this.connection !== connection) return;
    if (connection.ready) this.receiveContent(message);
    if (message.goAway) this.disconnected(connection);
  }

  private receiveContent(message: LiveMessage): void {
    if (message.interrupted) {
      this.player.stop();
      if (this.lifetime.signal.aborted) return;
      if (message.output) this.appendCaption('tutor', message.output);
      this.finishTurn(false);
      this.interruptedTurn = true;
      if (this.lifetime.signal.aborted) return;
    }

    if (message.input) this.appendCaption('user', message.input);
    if (!message.interrupted) {
      if (message.output) {
        this.tutorResponded = true;
        this.appendCaption('tutor', message.output);
      }
      for (const data of message.audio) {
        if (this.lifetime.signal.aborted) break;
        const pcm = decodePcm(data);
        if (pcm) {
          this.tutorResponded = true;
          this.player.enqueue(pcm);
        }
      }
      if (this.tutorResponded) this.interruptedTurn = false;
    }
    if (message.turnComplete) {
      if (!this.interruptedTurn) this.finishTurn(true);
      this.interruptedTurn = false;
    }
  }

  private appendCaption(role: LiveCaption['role'], text: string, typed = false): void {
    if (this.lifetime.signal.aborted) return;
    const id = this.activeCaptions[role];
    if (id === undefined) {
      const caption = { id: ++this.nextCaptionId, role, text, done: false };
      this.activeCaptions[role] = caption.id;
      this.update({ captions: [...this.state.captions, caption] });
    } else {
      this.update({ captions: this.state.captions.map((caption) =>
        caption.id === id ? { ...caption, text: caption.text + (typed ? ' ' : '') + text } : caption
      ) });
    }
  }

  private finishTurn(count: boolean): void {
    const { user, tutor } = this.activeCaptions;
    const completed = count && user !== undefined && this.tutorResponded;
    this.activeCaptions = {};
    this.tutorResponded = false;
    if (user === undefined && tutor === undefined) return;
    this.update({
      captions: this.state.captions.map((caption) =>
        caption.id === user || caption.id === tutor ? { ...caption, done: true } : caption
      ),
      turns: this.state.turns + Number(completed)
    });
  }

  sendText(text: string): boolean {
    const connection = this.connection;
    if (!connection || !text.trim() || !this.send(connection, textMessage(text))) return false;
    this.appendCaption('user', text, true);
    return true;
  }

  /** Tắt micro nhưng vẫn giữ cuộc gọi: không một mẫu tiếng nào rời máy cho tới khi bật lại, kể cả sau khi nối lại. */
  setMuted(muted: boolean): void {
    if (this.lifetime.signal.aborted || this.muted === muted) return;
    this.muted = muted;
    if (!muted) return;
    if (this.connection) this.send(this.connection, audioEndMessage());
    if (this.state.micLevel) this.update({ micLevel: 0 });
  }

  private send(connection: Connection, data: string, setup = false): boolean {
    if (this.connection !== connection || (!setup && !connection.ready) || connection.socket.readyState !== 1) return false;
    try {
      connection.socket.send(data);
      return true;
    } catch {
      this.disconnected(connection);
      return false;
    }
  }

  /** The caller owns the camera stream. Passing null cancels the capture schedule. */
  setVideo(video: HTMLVideoElement | null): void {
    if (this.lifetime.signal.aborted || this.video === video) return;
    this.video = video;
    this.videoRevision++;
    this.clock.clearInterval(this.videoTimer);
    this.videoTimer = video ? this.clock.setInterval(() => void this.captureFrame(video), VIDEO_INTERVAL_MS) : undefined;
  }

  private async captureFrame(video: HTMLVideoElement): Promise<void> {
    const connection = this.connection;
    if (!connection?.ready || connection.socket.readyState !== 1 || this.framePending ||
      connection.socket.bufferedAmount >= VIDEO_BUFFER_LIMIT) return;
    const revision = this.videoRevision;
    this.framePending = true;
    try {
      const frame = await this.grabFrame(video);
      if (revision === this.videoRevision && connection.socket.bufferedAmount < VIDEO_BUFFER_LIMIT) {
        this.send(connection, videoMessage(frame.base64));
      }
    } catch {
      // The camera may still be starting or may have just been switched off.
    } finally {
      this.framePending = false;
    }
  }

  /** Tears down local resources synchronously and resolves after attempting /end. */
  stop(reason: 'stop' | 'background' = 'stop'): Promise<void> {
    return this.finish(reason);
  }

  private finish(reason: LiveEndReason, error?: LiveError): Promise<void> {
    if (this.ending) return this.ending;
    this.ending = Promise.resolve(this.allocation).then(async () => {
      const id = this.sessionId;
      if (!id) return;
      this.sessionId = undefined;
      try {
        await this.api(`/v1/live/session/${id}/end`, { method: 'POST', schema: LiveEndResponseSchema });
      } catch {
        // Gateway also expires abandoned reservations.
      }
    });

    this.lifetime.abort();
    this.clock.clearTimeout(this.expiry);
    this.clock.clearInterval(this.countdown);
    this.clock.clearInterval(this.heartbeat);
    this.clock.clearInterval(this.videoTimer);
    this.video = null;
    this.videoRevision++;
    this.mic.cancel();
    this.closeSocket();
    this.unsubscribePlayer?.();
    this.player.stop();
    this.player.dispose?.();
    this.credentials = undefined;
    this.handle = undefined;
    this.resolveStart?.();
    this.resolveStart = undefined;
    this.activeCaptions = {};
    this.update({
      phase: error ? 'failed' : 'ended',
      ...(error ? { error } : { reason }),
      captions: this.state.captions.map((caption) => caption.done ? caption : { ...caption, done: true }),
      micLevel: 0,
      ...(reason === 'time' && { remainingSeconds: 0 })
    });
    return this.ending;
  }

  async fetchWords(captions: readonly LiveCaption[], signal?: AbortSignal): Promise<LiveWordsResult> {
    const turns = captions.filter(({ text }) => text.trim().length > 0).slice(-60)
      .map(({ role, text }) => ({ role: role === 'tutor' ? 'assistant' : 'user', text: text.slice(0, 500) }));
    if (!turns.some(({ role }) => role === 'assistant')) return [];
    const body = LiveWordsRequestSchema.safeParse({ turns });
    if (!body.success) return 'error';

    const load = async () => (await this.api('/v1/live/words', {
      method: 'POST', body: body.data, schema: LiveWordsResponseSchema, signal
    })).newWords;
    if (signal?.aborted) return 'error';
    try {
      return await load();
    } catch (error) {
      if (!(error instanceof GatewayRequestError)) return 'error';
      if (error.kind === 'quota') return 'quota';
      if (signal?.aborted || (error.status !== undefined && error.status < 500) ||
        !['unavailable', 'server', 'timeout', 'offline'].includes(error.kind)) return 'error';
    }

    await new Promise<void>((resolve) => {
      const finish = () => {
        this.clock.clearTimeout(timer);
        signal?.removeEventListener('abort', finish);
        resolve();
      };
      const timer = this.clock.setTimeout(finish, 2000);
      signal?.addEventListener('abort', finish, { once: true });
    });
    if (signal?.aborted) return 'error';
    try {
      return await load();
    } catch (error) {
      return error instanceof GatewayRequestError && error.kind === 'quota' ? 'quota' : 'error';
    }
  }

  private update(patch: Partial<LiveState>): void {
    this.state = { ...this.state, ...patch };
    this.options.onState(this.state);
  }
}
