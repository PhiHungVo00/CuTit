import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const KEY = 'a'.repeat(64);
const BASE = 'http://gw.test';
const sample = 'Xin chào';
const fetchAudio = vi.fn<typeof fetch>();
let audio: HTMLAudioElement;
const played = vi.fn();
const paused = vi.fn();

beforeEach(async () => {
  vi.resetModules();
  const [{ configureGateway }, { learnerStore }] = await Promise.all([
    import('@vietlearning/api-client'),
    import('@vietlearning/state')
  ]);
  fetchAudio.mockReset();
  played.mockClear();
  paused.mockClear();
  audio = {
    play: async () => { played(audio.src, audio.playbackRate); queueMicrotask(() => audio.onended?.(new Event('ended'))); },
    pause: paused
  } as unknown as HTMLAudioElement;
  configureGateway({ baseUrl: BASE });
  learnerStore.setState((s) => ({ preferences: { ...s.preferences, dialect: 'south' } }));
  vi.stubGlobal('fetch', fetchAudio);
});
afterEach(() => vi.unstubAllGlobals());

it('thiếu gói miền đã chọn thì phát WAV gói chung miền Bắc', async () => {
  fetchAudio.mockImplementation(async (url) => String(url).endsWith('chung-north.json')
    ? Response.json({ items: { [sample]: KEY } }) : new Response(null, { status: 404 }));
  const { playSpeechFallback } = await import('./speechFallback');
  await playSpeechFallback(audio, sample, { rate: 0.75, signal: new AbortController().signal });
  expect(fetchAudio.mock.calls.map(([url]) => url)).toEqual([
    `${BASE}/audio/packs/chung-south.json`, `${BASE}/audio/packs/chung-north.json`
  ]);
  expect(played).toHaveBeenCalledWith(`${BASE}/audio/${KEY}.wav`, 0.75);
});

it('thiếu tệp thì POST synthesize và phát âm thanh trả về', async () => {
  const url = `${BASE}/voice.wav`;
  fetchAudio.mockImplementation(async (input) => String(input).endsWith('/synthesize')
    ? Response.json({ audioUrl: url, durationMs: 100, cached: false }) : Response.json({ items: {} }));
  const { playSpeechFallback } = await import('./speechFallback');
  await playSpeechFallback(audio, sample, { rate: 0.85, signal: new AbortController().signal });
  expect(fetchAudio).toHaveBeenCalledWith(`${BASE}/v1/speech/synthesize`, expect.objectContaining({ method: 'POST' }));
  expect(played).toHaveBeenCalledWith(url, 0.85);
});

it('503 thiếu nhà cung cấp chỉ gọi Gateway một lần trong phiên, mỗi lượt chỉ trả một lỗi', async () => {
  fetchAudio.mockImplementation(async (input) => String(input).endsWith('/synthesize')
    ? Response.json({ error: 'tts_provider_not_configured' }, { status: 503 }) : Response.json({ items: {} }));
  const { playSpeechFallback } = await import('./speechFallback');
  const options = { rate: 1, signal: new AbortController().signal };
  await expect(playSpeechFallback(audio, sample, options)).rejects.toMatchObject({ status: 503 });
  await expect(playSpeechFallback(audio, sample, options)).rejects.toMatchObject({ status: 503 });
  expect(fetchAudio.mock.calls.filter(([url]) => String(url).endsWith('/synthesize'))).toHaveLength(1);
  expect(played).not.toHaveBeenCalled();
});

it('hủy tín hiệu thì dừng thẻ audio đang phát', async () => {
  fetchAudio.mockResolvedValue(Response.json({ items: { [sample]: KEY } }));
  audio.play = async () => { played(); };
  const { playSpeechFallback } = await import('./speechFallback');
  const controller = new AbortController();
  const rejected = expect(playSpeechFallback(audio, sample, { rate: 1, signal: controller.signal })).rejects.toThrow();
  await vi.waitFor(() => expect(played).toHaveBeenCalled());
  controller.abort();
  await rejected;
  expect(paused).toHaveBeenCalledOnce();
});
