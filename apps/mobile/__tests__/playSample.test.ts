import type * as PlaySampleModule from '../src/audio/playSample';

const BASE = 'http://gw.test';
const KEY_A = 'a'.repeat(64);
const KEY_B = 'b'.repeat(64);
const KEY_C = 'c'.repeat(64);

const mockStorage = new Map<string, string>();
let mockNoopSpeech=false, mockSpeechReadFailed=false;
const mockAlert = jest.fn();
const mockRequest = jest.fn();
const mockSessionInfo = jest.fn();
const mockSessionGetToken = jest.fn();
const mockSessionGetUserToken = jest.fn();
const mockNative = {
  stop: jest.fn<Promise<void>, []>(async () => undefined),
  play: jest.fn<Promise<void>, [string, number]>(async () => undefined),
  speak: jest.fn<Promise<void>, [string, number]>(async () => undefined),
};
let mockContentVersion = 0;
jest.mock('../src/content/source', () => ({ getContentVersion: () => mockContentVersion }));

let mockActiveNative: typeof mockNative | undefined = mockNative;

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (k: string) => {if(mockSpeechReadFailed&&k==='cutit_rn_speech_preferences')throw Error('disk-read');return mockStorage.get(k) ?? null;},
    setItem: async (k: string, v: string) => {
      if (!(mockNoopSpeech&&k==='cutit_rn_speech_preferences')) mockStorage.set(k, v);
    },
  },
}));

class MockGatewayRequestError extends Error {
  constructor(
    public readonly kind: string,
    message: string,
    public readonly status?: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'GatewayRequestError';
  }
}

jest.mock('@vietlearning/api-client', () => ({
  GatewayRequestError: MockGatewayRequestError,
  gatewayBaseUrl: () => BASE,
  request: (...args: unknown[]) => mockRequest(...args),
}));

jest.mock('../src/auth/session', () => ({
  session: {
    info: () => mockSessionInfo(),
    getToken: () => mockSessionGetToken(),
    getUserToken: (...args: unknown[]) => mockSessionGetUserToken(...args),
  },
}));

jest.mock('react-native', () => ({
  Alert: { alert: (...args: unknown[]) => mockAlert(...args) },
  NativeModules: {
    get CuTitPlayback() {
      return mockActiveNative;
    },
  },
}));

const mockFetch = jest.fn();

let isAudioBusy: () => boolean = () => false;

function loadAudio(): typeof PlaySampleModule {
  let mod!: typeof PlaySampleModule;
  jest.isolateModules(() => {
    ({ isAudioBusy } = require('@vietlearning/shared/audio/focus') as {
      isAudioBusy: () => boolean;
    });
    mod = require('../src/audio/playSample') as typeof PlaySampleModule;
  });
  return mod;
}

function packResponse(items: Record<string, unknown>, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({ items }),
  } as Response;
}

beforeEach(() => {
  mockStorage.clear();mockNoopSpeech=false;mockSpeechReadFailed=false;
  mockContentVersion = 0;
  mockActiveNative = mockNative;
  mockAlert.mockReset();
  mockRequest.mockReset();
  mockSessionInfo.mockReset().mockResolvedValue({ userId: 'u1' });
  mockSessionGetToken.mockReset().mockResolvedValue('tok');
  mockSessionGetUserToken.mockReset().mockResolvedValue('tok');
  mockNative.stop.mockReset().mockResolvedValue(undefined);
  mockNative.play.mockReset().mockResolvedValue(undefined);
  mockNative.speak.mockReset().mockResolvedValue(undefined);
  mockFetch.mockReset().mockResolvedValue(packResponse({}, 404));
  (globalThis as unknown as { fetch: typeof fetch }).fetch =
    mockFetch as unknown as typeof fetch;
});

describe('playSample – exact unit/common audio before generic fallback for lessons', () => {
  it('1. prefers unit pack audio over TTS, chung pack, and gateway synthesize', async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url === `${BASE}/audio/packs/u1-south.json`) {
        return packResponse({ 'Xin chào': KEY_A });
      }
      return packResponse({}, 404);
    });
    const audio = loadAudio();
    await audio.playSample('Xin chào', { pack: 'u1', dialect: 'south' });

    expect(mockNative.play).toHaveBeenCalledTimes(1);
    expect(mockNative.play).toHaveBeenCalledWith(`${BASE}/audio/${KEY_A}.wav`, 1);
    expect(mockNative.speak).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
    expect(isAudioBusy()).toBe(false);
  });

  it('2. falls back from missing unit pack to exact chung pack before device TTS', async () => {
    const events: string[] = [];
    mockFetch.mockImplementation(async (url: string) => {
      events.push(`fetch:${url}`);
      if (url === `${BASE}/audio/packs/chung-south.json`) {
        return packResponse({ 'Xin chào': KEY_B });
      }
      return packResponse({}, 404);
    });
    mockNative.speak.mockImplementation(async () => {
      events.push('tts');
    });
    const audio = loadAudio();
    await audio.playSample('Xin chào', { pack: 'u1', dialect: 'south' });

    expect(events).toEqual([
      `fetch:${BASE}/audio/packs/u1-south.json`,
      `fetch:${BASE}/audio/packs/chung-south.json`,
    ]);
    expect(mockNative.speak).not.toHaveBeenCalled();
    expect(mockNative.play).toHaveBeenCalledWith(`${BASE}/audio/${KEY_B}.wav`, 0.85);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('an unlabeled lesson uses the generic device voice only after both exact packs miss', async () => {
    mockStorage.set('cutit_rn_speech_preferences', JSON.stringify({ dialect: 'south', speed: 1, voiceId: 'vi-VN-Standard-C' }));
    const audio = loadAudio();
    await audio.playSample('Xin chào', { pack: 'u1' });
    expect(mockFetch.mock.calls.map(([url]) => url)).toEqual([
      `${BASE}/audio/packs/u1-south.json`,
      `${BASE}/audio/packs/chung-south.json`,
    ]);
    expect(mockNative.speak).toHaveBeenCalledWith('Xin chào', 0.85);
    expect(mockNative.play).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it.each(['central', 'south'] as const)('M6 comparison plays exact %s audio rather than the default North voice', async (dialect) => {
    mockFetch.mockImplementation(async (url: string) => url.endsWith(`chung-${dialect}.json`)
      ? packResponse({ 'Xin chào': KEY_B })
      : packResponse({ 'Xin chào': KEY_A }));
    const audio = loadAudio();
    await audio.playSample('Xin chào', { pack: 'chung', dialect });
    expect(mockFetch.mock.calls.map(([url]) => url)).toEqual([`${BASE}/audio/packs/chung-${dialect}.json`]);
    expect(mockNative.play.mock.calls).toEqual([[`${BASE}/audio/${KEY_B}.wav`, 1]]);
    expect(mockNative.speak).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
    expect(mockAlert).not.toHaveBeenCalled();
    expect(isAudioBusy()).toBe(false);
  });

  it.each(['missing', 'playback-error'] as const)('M6 comparison reports exact South unavailable (%s) instead of generic or North audio', async (mode) => {
    mockFetch.mockImplementation(async (url: string) => url.endsWith('chung-south.json')
      ? packResponse(mode === 'missing' ? {} : { 'Xin chào': KEY_B })
      : packResponse({ 'Xin chào': KEY_A }));
    mockNative.play.mockRejectedValueOnce(new Error('wav failed'));
    const audio = loadAudio();
    await audio.playSample('Xin chào', { pack: 'chung', dialect: 'south' });
    expect(mockFetch.mock.calls.map(([url]) => url)).toEqual([`${BASE}/audio/packs/chung-south.json`]);
    expect(mockNative.play.mock.calls).toEqual(mode === 'missing' ? [] : [[`${BASE}/audio/${KEY_B}.wav`, 1]]);
    expect(mockNative.speak).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
    expect(mockAlert).toHaveBeenCalledWith('Chưa có mẫu giọng miền này', 'Chưa phát được mẫu âm thanh đúng miền. Hãy thử lại sau.');
    expect(isAudioBusy()).toBe(false);
  });

  it('3. deduplicates exact unit/common keys before ordinary generic fallback', async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url === `${BASE}/audio/packs/u1-south.json`) {
        return packResponse({ 'Xin chào': KEY_A });
      }
      if (url === `${BASE}/audio/packs/chung-south.json`) {
        return packResponse({ 'Xin chào': KEY_A });
      }
      if (url === `${BASE}/audio/packs/chung-north.json`) {
        return packResponse({ 'Xin chào': KEY_B });
      }
      return packResponse({}, 404);
    });
    mockNative.play
      .mockRejectedValueOnce(new Error('wav-a-failed'))
      .mockResolvedValueOnce(undefined);
    mockNative.speak.mockRejectedValueOnce(new Error('no-tts'));

    const audio = loadAudio();
    await audio.playSample('Xin chào', { pack: 'u1', dialect: 'south' });

    // KEY_A tried once (unit pack); chung-south same KEY_A skipped; chung-north KEY_B played
    expect(mockNative.play.mock.calls).toEqual([
      [`${BASE}/audio/${KEY_A}.wav`, 1],
      [`${BASE}/audio/${KEY_B}.wav`, 0.85],
    ]);
    expect(mockNative.speak).toHaveBeenCalledTimes(1);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('4. does not fetch chung-north twice when dialect is north; falls through to synthesize', async () => {
    mockRequest.mockResolvedValue({
      audioUrl: `${BASE}/tts/out.wav`,
      durationMs: 200,
      cached: false,
    });
    const audio = loadAudio();
    mockNative.speak.mockRejectedValueOnce(new Error('no-tts'));

    await audio.playSample('Xin chào', { dialect: 'north' });

    expect(mockFetch.mock.calls.map(([u]) => u)).toEqual([
      `${BASE}/audio/packs/chung-north.json`,
    ]);
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(mockRequest).toHaveBeenCalledWith(
      '/v1/speech/synthesize',
      expect.objectContaining({
        body: {
          text: 'Xin chào',
          dialect: 'north',
          voiceId: 'vi-VN-Standard-A',
          speed: 1,
        },
      }),
    );
    expect(mockNative.play).toHaveBeenCalledWith(`${BASE}/tts/out.wav`, 0.85);
  });

  it('5. without options.pack, starts at device TTS then chung-<dialect> then chung-north', async () => {
    const order: string[] = [];
    mockNative.speak.mockImplementation(async () => {
      order.push('tts');
      throw new Error('no-tts');
    });
    mockFetch.mockImplementation(async (url: string) => {
      order.push(`fetch:${url}`);
      if (url.endsWith('chung-central.json')) {
        return packResponse({ 'Cảm ơn': KEY_C });
      }
      return packResponse({}, 404);
    });
    mockNative.play.mockImplementation(async (url: string) => {
      order.push(`play:${url}`);
    });

    const audio = loadAudio();
    await audio.playSample('Cảm ơn', { dialect: 'central' });

    expect(order).toEqual([
      'tts',
      `fetch:${BASE}/audio/packs/chung-central.json`,
      `play:${BASE}/audio/${KEY_C}.wav`,
    ]);
  });
});

describe('playSample – rates, voices, validation, chunking, focus, abort', () => {
  it('applies slow=0.75 to unit pack directly, and prefs.speed * baseRate * slow clamped [0.3, 2.5] to TTS/chung/synthesize', async () => {
    mockStorage.set(
      'cutit_rn_speech_preferences',
      JSON.stringify({
        dialect: 'north',
        speed: 1.2,
        voiceId: 'vi-VN-Standard-B',
      }),
    );
    mockFetch.mockImplementation(async (url: string) => {
      if (url.endsWith('u1-north.json')) return packResponse({ A: KEY_A });
      if (url.endsWith('chung-north.json')) return packResponse({ B: KEY_B });
      return packResponse({}, 404);
    });
    const audio = loadAudio();

    await audio.playSample('A', { pack: 'u1', slow: true, baseRate: 0.9 });
    expect(mockNative.play).toHaveBeenLastCalledWith(
      `${BASE}/audio/${KEY_A}.wav`,
      0.75,
    );

    mockNative.speak.mockRejectedValueOnce(new Error('no-tts'));
    await audio.playSample('B', { slow: true, baseRate: 0.85 });
    expect(mockNative.play).toHaveBeenLastCalledWith(
      `${BASE}/audio/${KEY_B}.wav`,
      1.2 * 0.85 * 0.75,
    );

    // Override dialect uses default voice for target dialect instead of prefs.voiceId
    mockNative.speak.mockRejectedValueOnce(new Error('no-tts'));
    mockRequest.mockResolvedValue({
      audioUrl: `${BASE}/tts/s.wav`,
      durationMs: 100,
      cached: false,
    });
    await audio.playSample('C', { dialect: 'south', baseRate: 5 });
    expect(mockRequest).toHaveBeenCalledWith(
      '/v1/speech/synthesize',
      expect.objectContaining({
        body: {
          text: 'C',
          dialect: 'south',
          voiceId: 'vi-VN-Standard-C',
          speed: 1,
        },
      }),
    );
    expect(mockNative.play).toHaveBeenLastCalledWith(`${BASE}/tts/s.wav`, 2.5);
  });

  it('normalizes NFC, rejects invalid SHA-256 keys, guards prototype keys, caches 404 and retries 500', async () => {
    const nfd = 'Xin cha\u0300o';
    const nfc = nfd.normalize('NFC');
    let chungCalls = 0;
    mockFetch.mockImplementation(async (url: string) => {
      if (url.endsWith('u1-north.json')) {
        return packResponse({
          [nfd]: KEY_A,
          bad: '../traversal',
          short: 'abc123',
        });
      }
      if (url.endsWith('u2-north.json')) return packResponse({}, 404);
      if (url.endsWith('chung-north.json')) {
        chungCalls++;
        if (chungCalls === 1) return packResponse({}, 500);
        return packResponse({ retryOk: KEY_B });
      }
      return packResponse({}, 404);
    });

    const audio = loadAudio();
    await audio.playSample(nfc, { pack: 'u1', dialect: 'north' });
    expect(mockNative.play).toHaveBeenCalledWith(`${BASE}/audio/${KEY_A}.wav`, 1);

    // Prototype key never matches
    await audio.playSample('toString', { pack: 'u1', dialect: 'north' });
    expect(mockNative.speak).toHaveBeenCalledWith('toString', 0.85);

    // 404 cached permanently
    await audio.playSample('x', { pack: 'u2', dialect: 'north' });
    await audio.playSample('x', { pack: 'u2', dialect: 'north' });
    expect(
      mockFetch.mock.calls.filter(([u]) => String(u).endsWith('u2-north.json')),
    ).toHaveLength(1);

    // 500 evicts cache so next call retries
    mockNative.speak.mockRejectedValue(new Error('no-tts'));
    mockRequest.mockResolvedValue({
      audioUrl: `${BASE}/tts/fallback.wav`,
      durationMs: 100,
      cached: false,
    });
    await audio.playSample('retryOk', { dialect: 'north' });
    await audio.playSample('retryOk', { dialect: 'north' });
    expect(chungCalls).toBe(2);
    expect(mockNative.play).toHaveBeenLastCalledWith(
      `${BASE}/audio/${KEY_B}.wav`,
      0.85,
    );
  });

  it('chunks synthesize requests longer than 500 chars at word boundary', async () => {
    const longText = `${'từ '.repeat(180)}cuối`;
    expect(longText.length).toBeGreaterThan(500);
    mockNative.speak.mockRejectedValue(new Error('no-tts'));
    mockRequest.mockResolvedValue({
      audioUrl: `${BASE}/tts/chunk.wav`,
      durationMs: 100,
      cached: false,
    });

    const audio = loadAudio();
    await audio.playSample(longText, { dialect: 'north' });

    expect(mockRequest.mock.calls.length).toBeGreaterThanOrEqual(2);
    const sent = mockRequest.mock.calls.map(
      call => (call[1] as { body: { text: string } }).body.text,
    );
    expect(sent.every(s => s.length <= 500)).toBe(true);
    expect(sent.join(' ').replace(/\s+/g, ' ').trim()).toBe(longText.trim());
  });

  it('lazily creates guest session before synthesize and stops if session stays null', async () => {
    mockNative.speak.mockRejectedValue(new Error('no-tts'));
    mockSessionInfo.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    const audio = loadAudio();
    await audio.playSample('Xin chào', { dialect: 'north' });
    expect(mockSessionGetToken).toHaveBeenCalledTimes(1);
    expect(mockRequest).not.toHaveBeenCalled();

    mockSessionInfo
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ userId: 'guest-1' });
    mockRequest.mockResolvedValue({
      audioUrl: `${BASE}/tts/g.wav`,
      durationMs: 100,
      cached: false,
    });
    await audio.playSample('Xin chào', { dialect: 'north' });
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('releases audio focus on finish and when stopSample interrupts playback', async () => {
    let finishSpeak!: () => void;
    mockNative.speak.mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          finishSpeak = resolve;
        }),
    );

    const audio = loadAudio();
    const pending = audio.playSample(['Một', 'Hai'], { dialect: 'north' });
    await new Promise<void>(resolve => setImmediate(() => resolve()));
    expect(isAudioBusy()).toBe(true);

    audio.stopSample();
    expect(isAudioBusy()).toBe(false);
    expect(mockNative.stop).toHaveBeenCalled();

    finishSpeak();
    await pending;
    // Second item never started because turn was aborted
    expect(mockNative.speak).toHaveBeenCalledTimes(1);
  });

  it('handles missing native module in playRemoteAudio and fails fast in playSample without fetching manifests', async () => {
    mockActiveNative = undefined;
    const audio = loadAudio();
    await expect(audio.playRemoteAudio(`${BASE}/x.wav`)).rejects.toThrow(
      'playback-unavailable',
    );
    await audio.playSample('Xin chào', { pack: 'u1', dialect: 'north' });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockAlert).toHaveBeenCalledTimes(1);
    expect(isAudioBusy()).toBe(false);
  });

  it('remembers 503 tts_provider_not_configured so synthesize is only called once per session', async () => {
    mockNative.speak.mockRejectedValue(new Error('no-tts'));
    mockRequest.mockRejectedValueOnce(
      new MockGatewayRequestError(
        'unavailable',
        'TTS not configured',
        503,
        'tts_provider_not_configured',
      ),
    );
    const audio = loadAudio();
    await audio.playSample('Một', { dialect: 'north' });
    await audio.playSample('Hai', { dialect: 'north' });
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(mockAlert).toHaveBeenCalledTimes(2);
  });

  it('reuses already-loaded unit pack audio before chung pack when options.pack is omitted', async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url === `${BASE}/audio/packs/u1-south.json`) {
        return packResponse({ 'Xin chào': KEY_A });
      }
      if (url === `${BASE}/audio/packs/chung-south.json`) {
        return packResponse({ 'Xin chào': KEY_B });
      }
      return packResponse({}, 404);
    });
    const audio = loadAudio();
    await audio.playSample('Xin chào', { pack: 'u1', dialect: 'south' });
    expect(mockNative.play).toHaveBeenCalledWith(`${BASE}/audio/${KEY_A}.wav`, 1);

    mockNative.play.mockClear();
    mockFetch.mockClear();
    mockNative.speak.mockRejectedValueOnce(new Error('no-tts'));
    await audio.playSample('Xin chào', { dialect: 'south' });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockNative.play).toHaveBeenCalledWith(`${BASE}/audio/${KEY_A}.wav`, 0.85);
  });

  it('playRemoteAudio plays URL at rate 1 and releases audio focus on error', async () => {
    const audio = loadAudio();
    mockNative.play.mockRejectedValueOnce(new Error('boom'));
    await expect(audio.playRemoteAudio(`${BASE}/r.wav`)).rejects.toThrow('boom');
    expect(mockNative.play).toHaveBeenCalledWith(`${BASE}/r.wav`, 1);
    expect(isAudioBusy()).toBe(false);
  });

  it('getSpeechPreferences returns defaults and setSpeechPreferences persists updates', async () => {
    const audio = loadAudio();
    expect(await audio.getSpeechPreferences()).toEqual({
      dialect: 'north',
      speed: 1,
      voiceId: 'vi-VN-Standard-A',
    });

    audio.setSpeechPreferences({
      dialect: 'south',
      speed: 0.9,
      voiceId: 'vi-VN-Standard-C',
    });
    expect(await audio.getSpeechPreferences()).toEqual({
      dialect: 'south',
      speed: 0.9,
      voiceId: 'vi-VN-Standard-C',
    });
    expect(JSON.parse(mockStorage.get('cutit_rn_speech_preferences')!)).toEqual({
      dialect: 'south',
      speed: 0.9,
      voiceId: 'vi-VN-Standard-C',
    });
  });

  it('sanitizes corrupted speech preferences loaded from storage', async () => {
    mockStorage.set(
      'cutit_rn_speech_preferences',
      JSON.stringify({
        dialect: 'unknown',
        speed: 99,
        voiceId: 'not-a-real-voice',
      }),
    );
    const audio = loadAudio();
    expect(await audio.getSpeechPreferences()).toEqual({
      dialect: 'north',
      speed: 2.0,
      voiceId: 'vi-VN-Standard-A',
    });
  });

  it('rejects path-traversal pack names without fetching', async () => {
    mockNative.speak.mockResolvedValueOnce(undefined);
    const audio = loadAudio();
    await audio.playSample('Xin chào', { pack: '../secret', dialect: 'north' });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockNative.speak).toHaveBeenCalledWith('Xin chào', 0.85);
  });
});

it('pins audio to the applied release and ignores pack maps from the previous release', async () => {
  const audio = loadAudio();
  mockContentVersion = 1;
  mockFetch.mockImplementation(async (url: string) => {
    if (url === `${BASE}/audio/packs/u1-north.json?v=1`) return packResponse({ 'Xin chào': KEY_A });
    if (url === `${BASE}/audio/packs/chung-north.json`) return packResponse({ 'Xin chào': KEY_B });
    return packResponse({}, 404);
  });
  await audio.playSample('Xin chào', { pack: 'u1' });
  expect(mockNative.play).toHaveBeenLastCalledWith(`${BASE}/audio/${KEY_A}.wav`, 1);

  mockContentVersion = 3;
  mockNative.play.mockClear();
  mockNative.speak.mockRejectedValue(new Error('no voice'));
  await audio.playSample('Xin chào');
  expect(mockNative.play).toHaveBeenCalledTimes(1);
  expect(mockNative.play.mock.calls[0][0]).toBe(`${BASE}/audio/${KEY_B}.wav`);
  expect(mockFetch.mock.calls.map(([url]) => url)).toEqual([
    `${BASE}/audio/packs/u1-north.json?v=1`,
    `${BASE}/audio/packs/chung-north.json`,
  ]);
});


it('keeps shared chung fallback unversioned with an active release; unit remains pinned', async () => {
  mockContentVersion = 16;
  mockNative.speak.mockRejectedValue(new Error('no-vietnamese-voice'));
  mockFetch.mockImplementation(async (url: string) => {
    if (url === `${BASE}/audio/packs/u1-south.json?v=16`) return packResponse({}, 404);
    if (url === `${BASE}/audio/packs/chung-south.json`) return packResponse({}, 404);
    if (url === `${BASE}/audio/packs/chung-north.json`) return packResponse({ 'Xin chào': KEY_A });
    return packResponse({}, 404);
  });
  const audio = loadAudio();
  await audio.playSample('Xin chào', { pack: 'u1', dialect: 'south' });
  expect(mockFetch.mock.calls.map(([url]) => url)).toEqual([
    `${BASE}/audio/packs/u1-south.json?v=16`,
    `${BASE}/audio/packs/chung-south.json`,
    `${BASE}/audio/packs/chung-north.json`,
  ]);
  expect(mockNative.speak).toHaveBeenCalledTimes(1);
  expect(mockNative.play).toHaveBeenCalledWith(`${BASE}/audio/${KEY_A}.wav`, 0.85);
  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockAlert).not.toHaveBeenCalled();
});

it('keeps standalone tones pack unversioned with an active release', async () => {
  mockContentVersion = 16;
  mockFetch.mockImplementation(async (url: string) => {
    if (url === `${BASE}/audio/packs/tones-central.json`) return packResponse({ 'má': KEY_A });
    return packResponse({}, 404);
  });
  const audio = loadAudio();
  await audio.playSample('má', { pack: 'tones', dialect: 'central' });
  expect(mockFetch.mock.calls.map(([url]) => url)).toEqual([
    `${BASE}/audio/packs/tones-central.json`,
  ]);
  expect(mockNative.play).toHaveBeenCalledWith(`${BASE}/audio/${KEY_A}.wav`, 1);
  expect(mockNative.speak).not.toHaveBeenCalled();
  expect(mockRequest).not.toHaveBeenCalled();
});

test('update proof verifies real speech preferences and readback; changed no-op write or corrupt or failed disk blocks',async()=>{
 const audio=loadAudio();await audio.getSpeechPreferences();
 const initial=await audio.speechUpdateProof();expect(initial?.()).toBe(true);
 audio.setSpeechPreferences({dialect:'north',speed:.75,voiceId:'vi-VN-Standard-B'});
 const next=await audio.speechUpdateProof();expect(next?.()).toBe(true);expect(initial?.()).toBe(false);
 const raw=mockStorage.get('cutit_rn_speech_preferences');
 mockNoopSpeech=true;audio.setSpeechPreferences({dialect:'north',speed:1,voiceId:'vi-VN-Standard-B'});
 expect(await audio.speechUpdateProof()).toBeNull();expect(mockStorage.get('cutit_rn_speech_preferences')).toBe(raw);
 mockNoopSpeech=false;audio.setSpeechPreferences({dialect:'north',speed:1,voiceId:'vi-VN-Standard-B'});
 expect((await audio.speechUpdateProof())?.()).toBe(true);
 mockSpeechReadFailed=true;expect(await audio.speechUpdateProof()).toBeNull();mockSpeechReadFailed=false;
 mockStorage.set('cutit_rn_speech_preferences','{broken');expect(await audio.speechUpdateProof()).toBeNull();
});

test('a failed initial speech read may show defaults but is not durable update proof',async()=>{
 mockSpeechReadFailed=true;const audio=loadAudio();expect(await audio.getSpeechPreferences()).toMatchObject({dialect:'north',speed:1});
 expect(await audio.speechUpdateProof()).toBeNull();
 mockSpeechReadFailed=false;expect(await audio.speechUpdateProof()).toBeNull();
 audio.setSpeechPreferences({dialect:'north',speed:1,voiceId:'vi-VN-Standard-A'});
 expect((await audio.speechUpdateProof())?.()).toBe(true);
});
