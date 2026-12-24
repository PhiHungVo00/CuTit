import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GatewayRequestError } from '@vietlearning/api-client';
import { CaptureError } from '@vietlearning/audio-dsp';
import { LiveSession, type LiveRequest, type LiveState } from './liveSession';

class FakeSocket extends EventTarget {
  readyState = 0;
  bufferedAmount = 0;
  sent: object[] = [];
  send = vi.fn((data: string) => this.sent.push(JSON.parse(data)));
  close = vi.fn(() => { this.readyState = 3; this.dispatchEvent(new Event('close')); });

  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }

  message(value: object) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(value) }));
  }
}

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
};
const flush = () => vi.advanceTimersByTimeAsync(0);
const preferences = { persona: 'be_cu_tit', dialect: 'south', level: 1, explanationLanguage: 'en' } as const;
const id = '4148ef93-8d7f-45b8-ac63-0c6af0d05269';
const endPath = '/v1/live/session/' + id + '/end';
const beatPath = '/v1/live/session/' + id + '/heartbeat';
const context = (seconds = 60) => ({
  sessionId: id, token: 'auth_tokens/fake', url: 'wss://example.test/live', model: 'gemini-live',
  maxSeconds: seconds, expiresAt: new Date(Date.now() + seconds * 1000).toISOString(), heartbeatSeconds: 5
});

function fixture(useApiClient = false) {
  const sockets: FakeSocket[] = [];
  const openSocket = vi.fn((_url: string) => {
    const ws = new FakeSocket();
    sockets.push(ws);
    return ws;
  });
  const mic = {
    start: vi.fn(async (_level: (value: number) => void, _pcm: (chunk: Float32Array) => void) => {}),
    cancel: vi.fn()
  };
  let playing: (active: boolean) => void = () => {};
  const player = {
    subscribe: (cb: (active: boolean) => void) => { playing = cb; return () => { playing = () => {}; }; },
    enqueue: vi.fn((_pcm: Float32Array) => playing(true)),
    stop: vi.fn(() => playing(false))
  };
  const grabFrame = vi.fn(async (_video: HTMLVideoElement): Promise<{ base64: string }> => ({ base64: 'jpeg' }));
  const create = vi.fn(async () => context());
  const beat = vi.fn(async () => {});
  const end = vi.fn(async () => ({ usedSeconds: 30, remainingSeconds: 30 }));
  const words = vi.fn(async () => ({ newWords: [{ vi: 'chào', en: 'hello' }] }));
  const request = vi.fn(async (path: string, _options: unknown) => {
    switch (path) {
      case '/v1/live/session': return create();
      case beatPath: return beat();
      case endPath: return end();
      case '/v1/live/words': return words();
      default: throw new Error(path);
    }
  });
  const states: LiveState[] = [];
  const session = new LiveSession({
    openSocket, mic, player, grabFrame, request: useApiClient ? undefined : request as unknown as LiveRequest,
    clock: { now: Date.now, setTimeout, clearTimeout, setInterval, clearInterval },
    onState: (state) => states.push(state)
  });
  const start = (video = false) => session.start({ video, prefs: preferences });
  const connect = async (video = false) => {
    const starting = start(video);
    await flush();
    const socket = sockets[0];
    socket.open();
    socket.message({ setupComplete: {} });
    await starting;
    return socket;
  };
  return {
    session, sockets, openSocket, mic, player, grabFrame, create, beat, end, words, request, start, connect,
    state: () => states[states.length - 1]
  };
}

describe('LiveSession', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('allocates through Gateway and opens mic only after setupComplete, sending PCM and levels', async () => {
    const f = fixture();
    const starting = f.start(true);
    expect(f.state().phase).toBe('connecting');
    await flush();
    expect(f.request).toHaveBeenCalledWith('/v1/live/session', expect.objectContaining({
      method: 'POST', body: { ...preferences, video: true }
    }));
    expect(f.openSocket).toHaveBeenCalledWith('wss://example.test/live?access_token=auth_tokens%2Ffake');
    f.sockets[0].open();
    expect(f.sockets[0].sent).toEqual([{ setup: { model: 'models/gemini-live' } }]);
    expect(f.mic.start).not.toHaveBeenCalled();
    f.sockets[0].message({ setupComplete: {} });
    await starting;
    expect(f.state()).toMatchObject({ phase: 'listening', remainingSeconds: 60 });
    const [level, pcm] = f.mic.start.mock.calls[0];
    level(0.4);
    pcm(Float32Array.of(0));
    expect(f.state().micLevel).toBe(0.4);
    expect(f.sockets[0].sent[1]).toEqual({ realtimeInput: { audio: { data: 'AAA=', mimeType: 'audio/pcm;rate=16000' } } });
    await f.session.stop();
  });

  it('tắt micro: báo Google ngừng tiếng, không gửi mẫu nào cho tới khi bật lại, vẫn gõ được', async () => {
    const f = fixture();
    const socket = await f.connect();
    const [level, pcm] = f.mic.start.mock.calls[0];
    level(0.4);
    f.session.setMuted(true);
    expect(f.state().micLevel).toBe(0);
    expect(socket.sent[socket.sent.length - 1]).toEqual({ realtimeInput: { audioStreamEnd: true } });
    const count = socket.sent.length;
    await vi.advanceTimersByTimeAsync(100);
    level(0.4);
    pcm(Float32Array.of(0));
    expect(f.state().micLevel).toBe(0);
    expect(socket.sent).toHaveLength(count);
    expect(f.session.sendText('Xin chào')).toBe(true);
    f.session.setMuted(false);
    pcm(Float32Array.of(0));
    expect(socket.sent[socket.sent.length - 1]).toMatchObject({ realtimeInput: { audio: { data: 'AAA=' } } });
    await f.session.stop();
  });

  it('times out setup at four seconds including time waiting for the socket to open', async () => {
    const f = fixture();
    const starting = f.start();
    await vi.advanceTimersByTimeAsync(3999);
    expect(f.state().phase).toBe('connecting');
    await vi.advanceTimersByTimeAsync(1);
    await starting;
    expect(f.state()).toMatchObject({ phase: 'failed', error: { code: 'connection' } });
    expect(f.mic.start).not.toHaveBeenCalled();
    expect(f.sockets[0].close).toHaveBeenCalledOnce();
    expect(f.end).toHaveBeenCalledOnce();
  });

  it('stops before allocation completes and returns the late session exactly once', async () => {
    const f = fixture();
    const pending = deferred<ReturnType<typeof context>>();
    f.create.mockReturnValueOnce(pending.promise);
    const starting = f.start();
    const stopping = f.session.stop();
    expect(f.state().phase).toBe('ended');
    expect(f.player.stop).toHaveBeenCalledOnce();
    expect(f.end).not.toHaveBeenCalled();
    pending.resolve(context());
    await Promise.all([starting, stopping, f.session.stop()]);
    expect(f.openSocket).not.toHaveBeenCalled();
    expect(f.mic.start).not.toHaveBeenCalled();
    expect(f.end).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops synchronously during setup and ignores late messages and duplicate stop', async () => {
    const f = fixture();
    const starting = f.start();
    await flush();
    const socket = f.sockets[0];
    socket.open();
    socket.message({ setupComplete: {} });
    const stopping = f.session.stop();
    expect(socket.close).toHaveBeenCalledOnce();
    expect(f.player.stop).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    await Promise.all([starting, stopping, f.session.stop()]);
    expect(f.mic.start).not.toHaveBeenCalled();
    expect(f.end).toHaveBeenCalledOnce();
  });

  it('cancels permission pending on pagehide and ignores microphone events that race with stop', async () => {
    const f = fixture();
    const permission = deferred<void>();
    f.mic.start.mockReturnValueOnce(permission.promise);
    const starting = f.start();
    await flush();
    const socket = f.sockets[0];
    socket.open();
    socket.message({ setupComplete: {} });
    await flush();
    const [level, pcm] = f.mic.start.mock.calls[0];
    window.dispatchEvent(new Event('pagehide'));
    expect(f.mic.cancel).toHaveBeenCalledOnce();
    expect(socket.close).toHaveBeenCalledOnce();
    expect(f.player.stop).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    level(0.5);
    pcm(Float32Array.of(0));
    expect(socket.sent).toHaveLength(1);
    await f.session.stop();
    expect(f.end).toHaveBeenCalledOnce();
    permission.resolve();
    await starting;
    expect(f.state()).toMatchObject({ phase: 'ended', reason: 'background', micLevel: 0 });
  });

  it('stops a connected call on hidden visibilitychange', async () => {
    const f = fixture();
    const socket = await f.connect();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(f.state()).toMatchObject({ phase: 'ended', reason: 'background' });
    expect(socket.close).toHaveBeenCalledOnce();
    await f.session.stop();
    expect(f.end).toHaveBeenCalledOnce();
  });

  it.each([
    { maxSeconds: 600, expiresIn: 900 },
    { maxSeconds: 900, expiresIn: 600 },
  ])('stops at the earlier Gateway limit ($maxSeconds s, expiry in $expiresIn s)', async ({ maxSeconds, expiresIn }) => {
    const f = fixture();
    f.create.mockResolvedValueOnce({ ...context(expiresIn), maxSeconds });
    await f.connect();
    expect(f.state().remainingSeconds).toBe(600);
    await vi.advanceTimersByTimeAsync(599_000);
    expect(f.state()).toMatchObject({ phase: 'listening', remainingSeconds: 1 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.state()).toMatchObject({ phase: 'ended', reason: 'time', remainingSeconds: 0 });
    expect(f.end).toHaveBeenCalledOnce();
  });

  it('sends heartbeat on schedule and stops on 404', async () => {
    const f = fixture();
    await f.connect();
    await vi.advanceTimersByTimeAsync(4999);
    expect(f.beat).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(f.beat).toHaveBeenCalledOnce();
    expect(f.state().remainingSeconds).toBe(55);
    f.beat.mockRejectedValueOnce(new GatewayRequestError('server', '', 404));
    await vi.advanceTimersByTimeAsync(5000);
    expect(f.state()).toMatchObject({ phase: 'ended', reason: 'expired' });
    expect(f.end).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses api-client for POSTs including a 204 heartbeat with no JSON body', async () => {
    const fetch = vi.fn(async (url: string, _init: RequestInit) => {
      switch (new URL(url).pathname) {
        case '/v1/live/session': return Response.json(context());
        case beatPath: return new Response(null, { status: 204 });
        case endPath: return Response.json({ usedSeconds: 30, remainingSeconds: 30 });
        default: throw new Error('Unexpected test request');
      }
    });
    vi.stubGlobal('fetch', fetch);
    const f = fixture(true);
    await f.connect();
    await vi.advanceTimersByTimeAsync(5000);
    expect(f.state().phase).toBe('listening');
    await f.session.stop();
    expect(fetch.mock.calls.map(([url, init]) => [new URL(url).pathname, init.method])).toEqual([
      ['/v1/live/session', 'POST'], [beatPath, 'POST'], [endPath, 'POST']
    ]);
  });

  it('terminates at the time limit and returns the reservation once', async () => {
    const f = fixture();
    f.create.mockResolvedValueOnce(context(3));
    await f.connect();
    await vi.advanceTimersByTimeAsync(3000);
    expect(f.state()).toMatchObject({ phase: 'ended', reason: 'time', remainingSeconds: 0 });
    expect(f.end).toHaveBeenCalledOnce();
  });

  it.each(['goAway', 'close'])('reconnects on %s exactly once with the same token and handle', async (event) => {
    const f = fixture();
    const first = await f.connect();
    first.message({ sessionResumptionUpdate: { newHandle: 'saved' } });
    await flush();
    if (event === 'goAway') first.message({ goAway: {} });
    else first.close();
    await flush();
    expect(f.state().phase).toBe('connecting');
    expect(f.openSocket.mock.calls[0]).toEqual(f.openSocket.mock.calls[1]);
    const second = f.sockets[1];
    second.open();
    expect(second.sent).toEqual([{ setup: { model: 'models/gemini-live', sessionResumption: { handle: 'saved' } } }]);
    second.message({ setupComplete: {}, sessionResumptionUpdate: { newHandle: 'new' } });
    await flush();
    expect(f.state().phase).toBe('listening');
    expect(f.mic.start).toHaveBeenCalledOnce();
    second.close();
    await flush();
    expect(f.openSocket).toHaveBeenCalledTimes(2);
    expect(f.state()).toMatchObject({ phase: 'failed', error: { code: 'connection' } });
    expect(f.end).toHaveBeenCalledOnce();
  });

  it('does not resume without a valid handle', async () => {
    const f = fixture();
    const socket = await f.connect();
    socket.message({ sessionResumptionUpdate: { newHandle: 'unusable', resumable: false }, goAway: {} });
    await flush();
    expect(f.openSocket).toHaveBeenCalledOnce();
    expect(f.state().phase).toBe('failed');
  });

  it('keeps the last usable handle when an update says its handle is not resumable', async () => {
    const f = fixture();
    const socket = await f.connect();
    socket.message({ sessionResumptionUpdate: { newHandle: 'saved' } });
    socket.message({ sessionResumptionUpdate: { newHandle: 'unusable', resumable: false }, goAway: {} });
    await flush();
    f.sockets[1].open();
    expect(f.sockets[1].sent[0]).toMatchObject({ setup: { sessionResumption: { handle: 'saved' } } });
    await f.session.stop();
    expect(f.end).toHaveBeenCalledOnce();
  });

  it('reports failed if the single reconnect never completes setup', async () => {
    const f = fixture();
    const socket = await f.connect();
    socket.message({ sessionResumptionUpdate: { newHandle: 'saved' }, goAway: {} });
    await flush();
    await vi.advanceTimersByTimeAsync(4000);
    expect(f.openSocket).toHaveBeenCalledTimes(2);
    expect(f.state()).toMatchObject({ phase: 'failed', error: { code: 'connection' } });
    expect(f.end).toHaveBeenCalledOnce();
  });

  it('skips capture ticks when busy and discards in-flight frames across disable or socket backpressure', async () => {
    const f = fixture();
    const video = document.createElement('video');
    const socket = await f.connect(true);
    f.session.setVideo(video);
    const frame = deferred<{ base64: string }>();
    f.grabFrame.mockReturnValueOnce(frame.promise);
    await vi.advanceTimersByTimeAsync(2000);
    expect(f.grabFrame).toHaveBeenCalledExactlyOnceWith(video);
    f.session.setVideo(null);
    f.session.setVideo(video);
    frame.resolve({ base64: 'old' });
    await flush();
    expect(socket.sent).toHaveLength(1);
    socket.bufferedAmount = 1_000_000;
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.grabFrame).toHaveBeenCalledOnce();
    socket.bufferedAmount = 0;
    const congested = deferred<{ base64: string }>();
    f.grabFrame.mockReturnValueOnce(congested.promise);
    await vi.advanceTimersByTimeAsync(1000);
    socket.bufferedAmount = 1_000_000;
    congested.resolve({ base64: 'busy' });
    await flush();
    expect(socket.sent).toHaveLength(1);
    socket.bufferedAmount = 0;
    await vi.advanceTimersByTimeAsync(1000);
    expect(socket.sent[1]).toEqual({ realtimeInput: { video: { data: 'jpeg', mimeType: 'image/jpeg' } } });
    f.session.setVideo(null);
    await vi.advanceTimersByTimeAsync(2000);
    expect(f.grabFrame).toHaveBeenCalledTimes(3);
    await f.session.stop();
  });

  it('accumulates caption fragments, interrupts playback, and counts complete exchanges once', async () => {
    const f = fixture();
    const socket = await f.connect();
    socket.message({ serverContent: { inputTranscription: { text: 'xin' } } });
    socket.message({ serverContent: {
      inputTranscription: { text: ' chào' }, outputTranscription: { text: 'Chào' },
      modelTurn: { parts: [{ inlineData: { data: 'AAA=' } }] }
    } });
    await flush();
    expect(f.state().phase).toBe('speaking');
    expect(f.player.enqueue).toHaveBeenCalledExactlyOnceWith(Float32Array.of(0));
    socket.message({ serverContent: {
      interrupted: true, turnComplete: true, modelTurn: { parts: [{ inlineData: { data: 'AAA=' } }] }
    } });
    await flush();
    expect(f.player.stop).toHaveBeenCalledOnce();
    expect(f.player.enqueue).toHaveBeenCalledOnce();
    expect(f.state()).toMatchObject({ phase: 'listening', turns: 0, captions: [
      { role: 'user', text: 'xin chào', done: true }, { role: 'tutor', text: 'Chào', done: true }
    ] });
    expect(f.session.sendText('bạn khỏe không?')).toBe(true);
    expect(socket.sent.at(-1)).toEqual({ realtimeInput: { text: 'bạn khỏe không?' } });
    socket.message({ serverContent: { outputTranscription: { text: 'Mình' } } });
    socket.message({ serverContent: { outputTranscription: { text: ' khỏe!' }, turnComplete: true } });
    socket.message({ serverContent: { turnComplete: true } });
    await flush();
    expect(f.state().turns).toBe(1);
    expect(f.state().captions.slice(-2)).toMatchObject([
      { role: 'user', text: 'bạn khỏe không?', done: true }, { role: 'tutor', text: 'Mình khỏe!', done: true }
    ]);
    expect(new Set(f.state().captions.map(({ id }) => id)).size).toBe(4);
    await f.session.stop();
    expect(f.session.sendText('late')).toBe(false);
  });

  it.each([
    [404, 'live_disabled', 'disabled'],
    [403, 'live_consent_required', 'consent_required'],
    [429, 'quota_exceeded', 'quota'],
    [503, 'live_unavailable', 'unavailable']
  ] as const)('maps Gateway status %s to %s (%s)', async (status, code, expected) => {
    const f = fixture();
    f.create.mockRejectedValueOnce(new GatewayRequestError('server', '', status, code));
    await f.start();
    expect(f.state()).toMatchObject({ phase: 'failed', error: { code: expected } });
    expect(f.end).not.toHaveBeenCalled();
  });

  it('reports a structured microphone error and releases the session', async () => {
    const f = fixture();
    f.mic.start.mockRejectedValueOnce(new CaptureError('permission-denied'));
    await f.connect();
    expect(f.state()).toMatchObject({ phase: 'failed', error: { code: 'mic', captureCode: 'permission-denied' } });
    expect(f.end).toHaveBeenCalledOnce();
  });

  it('limits words to contract size and maps tutor role', async () => {
    const f = fixture();
    const captions = Array.from({ length: 65 }, (_, id) => ({
      id, role: id % 2 ? 'tutor' as const : 'user' as const, text: String(id) + 'a'.repeat(550), done: true
    }));
    expect(await f.session.fetchWords(captions)).toEqual([{ vi: 'chào', en: 'hello' }]);
    const body = (f.request.mock.calls[0][1] as { body: { turns: { role: string; text: string }[] } }).body;
    expect(body.turns).toHaveLength(60);
    expect(body.turns[0]).toEqual({ role: 'assistant', text: '5' + 'a'.repeat(499) });
  });

  const tutorCaption = [{ id: 1, role: 'tutor', text: 'Cà phê', done: true }] as const;

  it.each(['unavailable', 'server', 'timeout', 'offline'] as const)('retries %s once after two seconds', async (kind) => {
    const f = fixture();
    f.words.mockRejectedValueOnce(new GatewayRequestError(kind, ''));
    const result = f.session.fetchWords(tutorCaption);
    await vi.advanceTimersByTimeAsync(1999);
    expect(f.words).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toEqual([{ vi: 'chào', en: 'hello' }]);
    expect(f.words).toHaveBeenCalledTimes(2);
  });

  it('distinguishes two failed attempts from a successful empty result', async () => {
    const f = fixture();
    const busy = new GatewayRequestError('unavailable', '', 503);
    f.words.mockRejectedValueOnce(busy).mockRejectedValueOnce(busy).mockResolvedValueOnce({ newWords: [] });
    const result = f.session.fetchWords(tutorCaption);
    await vi.advanceTimersByTimeAsync(4000);
    expect(await result).toBe('error');
    expect(f.words).toHaveBeenCalledTimes(2);
    expect(await f.session.fetchWords(tutorCaption)).toEqual([]);
  });

  it.each([
    ['quota', 429, 'quota'], ['unauthorized', 401, 'error'], ['server', 403, 'error'],
    ['invalid-request', 400, 'error'], ['contract', undefined, 'error']
  ] as const)('reports %s (%s) without retrying', async (kind, status, expected) => {
    const f = fixture();
    f.words.mockRejectedValueOnce(new GatewayRequestError(kind, '', status));
    const result = f.session.fetchWords(tutorCaption);
    await vi.advanceTimersByTimeAsync(4000);
    expect(await result).toBe(expected);
    expect(f.words).toHaveBeenCalledOnce();
  });

  it('skips the request when only the learner spoke', async () => {
    const f = fixture();
    expect(await f.session.fetchWords([{ ...tutorCaption[0], role: 'user' }])).toEqual([]);
    expect(f.words).not.toHaveBeenCalled();
  });

  it('cancels the pending retry when the learner leaves the summary', async () => {
    const f = fixture();
    const controller = new AbortController();
    f.words.mockRejectedValueOnce(new GatewayRequestError('unavailable', '', 503));
    const result = f.session.fetchWords(tutorCaption, controller.signal);
    await flush();
    controller.abort();
    await vi.advanceTimersByTimeAsync(2000);
    await result;
    expect(f.words).toHaveBeenCalledOnce();
    expect(f.request).toHaveBeenCalledWith('/v1/live/words', expect.objectContaining({ signal: controller.signal }));
  });
});
