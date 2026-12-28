import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioCaptureBridge, type AudioPlatformDriver, decodeWavPcm, readWavInfo } from '@vietlearning/audio-dsp';
import { learnerStore } from '@vietlearning/state';
import type { AssessResponse } from '@vietlearning/contracts/api';
import type { UserChange } from '@vietlearning/api-client/session';
import { useSentenceRecorder, type AssessFn } from './useSentenceRecorder';
import { NO_SENTENCE_SPEECH_MS } from './sentenceEndpoint';

type Owner = { userId: string; kind: 'account' | 'guest' };
const fixture = vi.hoisted(() => {
  const f = {
    owner: { userId: 'fixture-owner', kind: 'account' } as Owner | null,
    events: new Set<(event: UserChange) => void>(),
    beforeEnd: new Set<() => Promise<void>>(),
    info: vi.fn(),
    getToken: vi.fn(),
    getUserToken: vi.fn(),
  };
  return f;
});
vi.mock('@vietlearning/api-client/session', () => ({
  AUTH_STORAGE_KEY: 'fixture-auth-key',
  getAuthSession: () => ({
    info: fixture.info,
    getToken: fixture.getToken,
    getUserToken: fixture.getUserToken,
    onUserChange: (cb: (e: UserChange) => void) => { fixture.events.add(cb); return () => fixture.events.delete(cb); },
    onBeforeEnd: (cb: () => Promise<void>) => { fixture.beforeEnd.add(cb); return () => fixture.beforeEnd.delete(cb); },
  }),
}));

const score: AssessResponse = { score: 100, transcript: 'xin chào', mock: false, toneChecked: false,
  words: [{ expected: 'xin', heard: 'xin', status: 'correct' }, { expected: 'chào', heard: 'chào', status: 'correct' }], hints: [] };

// The platform mic is replaced by deterministic synthetic PCM; the real AudioCaptureBridge, sample clock,
// WAV encoder and parser run unchanged. No user recording or external STT/provider call.
class SyntheticCapture implements AudioPlatformDriver {
  private cb?: (rms: number, audioMs?: number) => void;
  private chunks: Float32Array[] = [];
  samples = 0;
  rate = 16000;
  clocked = true;
  startGate?: Promise<void>;
  start = vi.fn(async (cb?: (rms: number, audioMs?: number) => void) => { this.cb = cb; await this.startGate; });
  stop = vi.fn(async () => {
    this.cb = undefined;
    const pcm = new Float32Array(this.samples);
    let offset = 0;
    for (const x of this.chunks) { pcm.set(x, offset); offset += x.length; }
    return { pcm, sampleRate: this.rate, durationMs: this.samples / this.rate * 1000 };
  });
  cancel = vi.fn(() => { this.cb = undefined; });
  feed(ms: number, ampAt: (ms: number) => number) {
    const until = this.samples + Math.round(ms * this.rate / 1000);
    while (this.cb && this.samples < until) {
      const x = new Float32Array(Math.min(128, until - this.samples));
      let sq = 0;
      for (let i = 0; i < x.length; i++) {
        x[i] = ampAt((this.samples + i) / this.rate * 1000) * Math.sin(2 * Math.PI * 210 * (this.samples + i) / this.rate);
        sq += x[i]! * x[i]!;
      }
      this.chunks.push(x);
      this.samples += x.length;
      this.cb(Math.sqrt(sq / x.length), this.clocked ? this.samples / this.rate * 1000 : undefined);
    }
  }
}
const emit = (e: UserChange) => { for (const cb of [...fixture.events]) cb(e); };
const switchOwner = () => {
  fixture.owner = { userId: 'other-owner', kind: 'account' };
  emit({ reason: 'signed-in', userId: 'other-owner' });
};

beforeEach(() => {
  fixture.owner = { userId: 'fixture-owner', kind: 'account' };
  fixture.events.clear();
  fixture.beforeEnd.clear();
  fixture.info.mockReset().mockImplementation(async () => fixture.owner ? { ...fixture.owner, providers: [], recoveryCode: null } : null);
  fixture.getToken.mockReset().mockImplementation(async () => {
    fixture.owner = { userId: 'fixture-guest', kind: 'guest' };
    emit({ reason: 'guest', userId: fixture.owner.userId });
    return 'guest-token';
  });
  fixture.getUserToken.mockReset().mockImplementation(async (owner: Owner, retry?: string) => {
    if (fixture.owner?.userId !== owner.userId || fixture.owner.kind !== owner.kind) throw new Error('wrong synthetic owner');
    return retry ? 'refreshed-owner-token' : 'exact-owner-token';
  });
  learnerStore.getState().giveConsent('voice');
});
afterEach(() => { cleanup(); learnerStore.getState().revokeConsent('voice'); vi.useRealTimers(); });

function setup(assess: AssessFn = async () => score, initialKey = 'one') {
  const driver = new SyntheticCapture();
  const bridge = new AudioCaptureBridge(driver);
  const create = vi.fn(async () => bridge);
  const spy = vi.fn(assess);
  const hook = renderHook(({ key }) => useSentenceRecorder('xin chào', spy, create, key), { initialProps: { key: initialKey } });
  return { ...hook, driver, create, spy };
}
async function begin(h: ReturnType<typeof setup>) {
  await act(async () => h.result.current.start());
  expect(h.result.current.status).toBe('recording');
}
const utterance = (ms: number) => ms < 250 ? .001 : ms < 1200 ? (ms % 220 < 180 ? .12 : .003) : .001;

describe('automatic sentence endpoint: exact single final assessment', () => {
  it('sample-clock voice then quiet automatically finishes one real PCM WAV; result only from final response', async () => {
    let resolve!: (value: AssessResponse) => void;
    const h = setup(async (_wav, _text, _signal, token) => {
      expect(await token()).toBe('exact-owner-token');
      return new Promise<AssessResponse>(r => { resolve = r; });
    });
    await begin(h);
    await act(async () => {
      // Advance thousands of actual PCM sample milliseconds in one callback burst, without waiting wall seconds.
      h.driver.feed(5000, utterance);
      await h.result.current.stop(); // races automatic endpoint; no duplicate
    });
    await waitFor(() => expect(h.spy).toHaveBeenCalledTimes(1));
    expect(h.result.current.status).toBe('sending');
    expect(h.result.current.result).toBeNull();
    expect(h.driver.stop).toHaveBeenCalledOnce();
    const [wav, expected] = h.spy.mock.calls[0]!;
    const decoded = decodeWavPcm(new Uint8Array(wav))!;
    expect(expected).toBe('xin chào');
    expect(decoded.sampleRate).toBe(16000);
    expect(readWavInfo(new Uint8Array(wav))!.durationSec).toBeGreaterThan(2.1);
    expect(readWavInfo(new Uint8Array(wav))!.durationSec).toBeLessThan(2.5);
    expect(decoded.pcm.length).toBe(h.driver.samples);
    expect(decoded.pcm.some(n => Math.abs(n) > .08)).toBe(true);
    await act(async () => resolve({ ...score, score: 34, transcript: 'khác' }));
    expect(h.result.current.result?.score).toBe(34);
    expect(h.result.current.status).toBe('done');
    expect(fixture.getUserToken).toHaveBeenCalledWith({ userId: 'fixture-owner', kind: 'account' }, undefined);
  });
  it('no speech cancels capture with no upload, and does not create a session for silence', async () => {
    fixture.owner = null;
    const h = setup();
    await begin(h);
    await act(async () => h.driver.feed(5000, () => .001));
    expect(h.driver.cancel).toHaveBeenCalledOnce();
    expect(h.driver.stop).not.toHaveBeenCalled();
    expect(h.spy).not.toHaveBeenCalled();
    expect(h.result.current.error).toBe('no-speech');
    expect(fixture.getToken).not.toHaveBeenCalled();
  });
  it('no sample frames -> wall idle guard cancels, never sends an empty WAV', async () => {
    vi.useFakeTimers();
    const h = setup();
    await begin(h);
    await act(async () => vi.advanceTimersByTimeAsync(NO_SENTENCE_SPEECH_MS));
    expect(h.result.current.error).toBe('no-speech');
    expect(h.spy).not.toHaveBeenCalled();
  });
  it('a legacy meter without sample clock keeps manual/maximum fallback instead of inferring silence', async () => {
    vi.useFakeTimers();
    const h = setup();
    h.driver.clocked = false;
    await begin(h);
    await act(async () => h.driver.feed(1000, () => .1));
    await act(async () => vi.advanceTimersByTimeAsync(NO_SENTENCE_SPEECH_MS));
    expect(h.result.current.status).toBe('recording');
    expect(h.spy).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); await vi.dynamicImportSettled(); });
    expect(h.spy).toHaveBeenCalledOnce();
    expect(h.result.current.status).toBe('done');
  });
  it('manual stop preserved with quiet but genuine samples; lazy guest is exact current guest', async () => {
    fixture.owner = null;
    const h = setup(async (_wav, _text, _signal, getToken) => {
      expect(await getToken('old')).toBe('refreshed-owner-token');
      return score;
    });
    await begin(h);
    h.driver.feed(700, () => .005);
    await act(async () => h.result.current.stop());
    expect(h.spy).toHaveBeenCalledOnce();
    expect(h.result.current.result).toEqual(score);
    expect(fixture.getToken).toHaveBeenCalledOnce();
    expect(fixture.getUserToken).toHaveBeenCalledWith({ userId: 'fixture-guest', kind: 'guest' }, 'old');
  });
  it('actual WAV too short is refused, regardless of wall time', async () => {
    const h = setup();
    await begin(h);
    h.driver.feed(150, () => .12);
    await act(async () => h.result.current.stop());
    expect(h.result.current.error).toBe('too-short');
    expect(h.spy).not.toHaveBeenCalled();
  });
  it('continuous energy stops at the maximum with a real WAV and exactly one request', async () => {
    const h = setup();
    await begin(h);
    await act(async () => h.driver.feed(12000, ms => ms < 200 ? .001 : .2));
    await waitFor(() => expect(h.result.current.status).toBe('done'));
    const duration = readWavInfo(new Uint8Array(h.spy.mock.calls[0]![0]))!.durationSec;
    expect(duration).toBeGreaterThanOrEqual(8);
    expect(duration).toBeLessThan(8.02);
    expect(h.spy).toHaveBeenCalledOnce();
  });
  it('owner changes while recording: stop microphone, no request or result', async () => {
    const h = setup(); await begin(h);
    h.driver.feed(700, () => .1);
    await act(async () => switchOwner());
    await act(async () => h.result.current.stop());
    expect(h.driver.cancel).toHaveBeenCalledOnce();
    expect(h.spy).not.toHaveBeenCalled();
    expect(h.result.current.result).toBeNull();
  });
  it('cross-tab owner change is noticed; same-owner storage refresh does not cancel', async () => {
    const h = setup(); await begin(h);
    await act(async () => window.dispatchEvent(new StorageEvent('storage', { key: 'fixture-auth-key' })));
    expect(h.result.current.status).toBe('recording');
    fixture.owner = { userId: 'other-tab-owner', kind: 'account' };
    await act(async () => window.dispatchEvent(new StorageEvent('storage', { key: 'fixture-auth-key' })));
    expect(h.driver.cancel).toHaveBeenCalledOnce();
    expect(h.spy).not.toHaveBeenCalled();
  });
  it('consent revoked mid-assessment aborts signal and rejects late score', async () => {
    let resolve!: (result: AssessResponse) => void;
    const h = setup(async () => new Promise(r => { resolve = r; }));
    await begin(h);
    await act(async () => h.driver.feed(5000, utterance));
    await waitFor(() => expect(h.spy).toHaveBeenCalledOnce());
    const signal = h.spy.mock.calls[0]![2];
    await act(async () => learnerStore.getState().revokeConsent('voice'));
    expect(signal.aborted).toBe(true);
    await act(async () => resolve(score));
    expect(h.result.current.result).toBeNull();
    expect(h.result.current.status).toBe('idle');
  });
  it('manual and automatic Next race consumes the same actual returned result once', async () => {
    const h = setup(); await begin(h);
    await act(async () => h.driver.feed(5000, utterance));
    await waitFor(() => expect(h.result.current.result).toEqual(score));
    const consume = vi.fn();
    const current = h.result.current.result!;
    await act(async () => {
      const pair = await Promise.all([h.result.current.advanceResult(current, consume), h.result.current.advanceResult(current, consume)]);
      expect(pair).toEqual([true, false]);
    });
    expect(consume).toHaveBeenCalledOnce();
    expect(h.spy).toHaveBeenCalledOnce();
  });
  it('cross-tab owner changed before result consumption without a user-change event: no Next', async () => {
    const h = setup(); await begin(h);
    await act(async () => h.driver.feed(5000, utterance));
    await waitFor(() => expect(h.result.current.result).toEqual(score));
    const consume = vi.fn();
    fixture.owner = { userId: 'other-owner', kind: 'account' };
    await act(async () => {
      expect(await h.result.current.advanceResult(h.result.current.result!, consume)).toBe(false);
    });
    expect(consume).not.toHaveBeenCalled();
    expect(h.result.current.result).toBeNull();
  });
  it('consent revocation while Next verifies owner discards the pending progression', async () => {
    const h = setup(); await begin(h);
    await act(async () => h.driver.feed(5000, utterance));
    await waitFor(() => expect(h.result.current.result).toEqual(score));
    let finish!: (o: Owner & { providers: []; recoveryCode: null }) => void;
    fixture.info.mockImplementationOnce(() => new Promise(r => { finish = r; }));
    const consume = vi.fn();
    let advancing!: Promise<boolean>;
    await act(async () => { advancing = h.result.current.advanceResult(h.result.current.result!, consume); });
    await act(async () => {
      learnerStore.getState().revokeConsent('voice');
      finish({ userId: 'fixture-owner', kind: 'account', providers: [], recoveryCode: null });
      expect(await advancing).toBe(false);
    });
    expect(consume).not.toHaveBeenCalled();
  });
  it('owner change after score but before Next clears stale result', async () => {
    const h = setup(); await begin(h);
    await act(async () => h.driver.feed(5000, utterance));
    await waitFor(() => expect(h.result.current.result).toEqual(score));
    await act(async () => switchOwner());
    expect(h.result.current.result).toBeNull();
    expect(h.result.current.status).toBe('idle');
  });
  it('different question key even with same text cancels old capture; no old assessment', async () => {
    const h = setup(); await begin(h);
    h.driver.feed(700, () => .1);
    h.rerender({ key: 'different-question' });
    expect(h.driver.cancel).toHaveBeenCalledOnce();
    await act(async () => h.result.current.stop());
    expect(h.spy).not.toHaveBeenCalled();
  });
  it('owner switches while lazy startup identity is unresolved: stale tap cannot open microphone', async () => {
    let resolve!: (value: Owner & { providers: []; recoveryCode: null }) => void;
    fixture.info.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    const h = setup();
    let pending!: Promise<void>;
    await act(async () => { pending = h.result.current.start(); });
    await waitFor(() => expect(fixture.info).toHaveBeenCalledOnce());
    await act(async () => { switchOwner(); resolve({ userId: 'fixture-owner', kind: 'account', providers: [], recoveryCode: null }); await pending; });
    expect(h.create).not.toHaveBeenCalled();
    expect(h.driver.start).not.toHaveBeenCalled();
    expect(h.spy).not.toHaveBeenCalled();
    expect(h.result.current.status).toBe('idle');
  });
  it('real samples before async platform start resolves still endpoint once and cannot restart the mic', async () => {
    const h = setup();
    let release!: () => void;
    h.driver.startGate = new Promise<void>(r => { release = r; });
    let pending!: Promise<void>;
    await act(async () => { pending = h.result.current.start(); });
    await waitFor(() => expect(h.driver.start).toHaveBeenCalledOnce());
    await act(async () => h.driver.feed(5000, utterance));
    await waitFor(() => expect(h.result.current.status).toBe('done'));
    await act(async () => { release(); await pending; });
    expect(h.driver.stop).toHaveBeenCalledOnce();
    expect(h.spy).toHaveBeenCalledOnce();
    expect(h.result.current.status).toBe('done');
  });
  it('unmount while creating bridge cancels late creation without opening microphone', async () => {
    const driver = new SyntheticCapture();
    let resolve!: (b: AudioCaptureBridge) => void;
    const make = vi.fn(() => new Promise<AudioCaptureBridge>(r => { resolve = r; }));
    const assess = vi.fn(async () => score);
    const h = renderHook(() => useSentenceRecorder('xin chào', assess, make));
    let pending!: Promise<void>;
    await act(async () => { pending = h.result.current.start(); });
    await waitFor(() => expect(make).toHaveBeenCalledOnce());
    h.unmount();
    await act(async () => { resolve(new AudioCaptureBridge(driver)); await pending; });
    expect(driver.start).not.toHaveBeenCalled();
    expect(driver.cancel).toHaveBeenCalledOnce();
    expect(assess).not.toHaveBeenCalled();
  });
});
