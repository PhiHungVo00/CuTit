import { describe, expect, it, vi } from 'vitest';
import { createVoiceRecorder, MAX_VOICE_MS, MIN_VOICE_MS, type RecorderDeps } from './voiceRecorder';

function rig() {
  let t = 0;
  const timers: Array<{ at: number; fn: () => void; id: number }> = [];
  let nid = 1;
  const stopTrack = vi.fn();
  const stream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
  class FakeRecorder {
    static isTypeSupported = (m: string) => m.startsWith('audio/webm');
    state: 'inactive' | 'recording' = 'inactive';
    mimeType: string;
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    constructor(_s: MediaStream, o?: { mimeType?: string }) {
      this.mimeType = o?.mimeType ?? '';
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['opus-bytes'], { type: this.mimeType }) });
      this.onstop?.();
    }
  }
  const deps: RecorderDeps = {
    getUserMedia: vi.fn(async () => stream),
    MediaRecorder: FakeRecorder as never,
    now: () => t,
    setTimeout: (fn, ms) => {
      const id = nid++;
      timers.push({ at: t + ms, fn, id });
      return id;
    },
    clearTimeout: (id) => {
      const i = timers.findIndex((x) => x.id === id);
      if (i >= 0) timers.splice(i, 1);
    }
  };
  const advance = (ms: number) => {
    t += ms;
    for (const x of [...timers].filter((x) => x.at <= t)) {
      timers.splice(timers.indexOf(x), 1);
      x.fn();
    }
  };
  return { deps, advance, stopTrack };
}

describe('createVoiceRecorder', () => {
  it('giữ để nói → dừng: có tệp, đúng thời lượng, micro được trả lại', async () => {
    const { deps, advance, stopTrack } = rig();
    const r = createVoiceRecorder(deps);
    await r.start();
    advance(2000);
    const res = await r.stop();
    expect(res.tooShort).toBe(false);
    expect(res.durationMs).toBe(2000);
    expect(res.blob?.type).toMatch(/^audio\/webm/);
    expect(stopTrack).toHaveBeenCalled();
  });
  it('chạm ngắn < 0,5 giây → bỏ (tooShort, không có tệp)', async () => {
    const { deps, advance } = rig();
    const r = createVoiceRecorder(deps);
    await r.start();
    advance(MIN_VOICE_MS - 100);
    const res = await r.stop();
    expect(res.tooShort).toBe(true);
    expect(res.blob).toBeNull();
  });
  it('hủy → không có kết quả và micro được trả lại', async () => {
    const { deps, advance, stopTrack } = rig();
    const r = createVoiceRecorder(deps);
    const auto = vi.fn();
    await r.start(auto);
    advance(3000);
    r.cancel();
    expect(stopTrack).toHaveBeenCalled();
    advance(MAX_VOICE_MS);
    expect(auto).not.toHaveBeenCalled();
  });
  it('đủ 120 giây → tự dừng và báo kết quả', async () => {
    const { deps, advance, stopTrack } = rig();
    const r = createVoiceRecorder(deps);
    const auto = vi.fn();
    await r.start(auto);
    advance(MAX_VOICE_MS);
    await vi.waitFor(() => expect(auto).toHaveBeenCalledTimes(1));
    expect(auto.mock.calls[0]![0].durationMs).toBe(MAX_VOICE_MS);
    expect(stopTrack).toHaveBeenCalled();
  });
  it('từ chối quyền micro → ném lỗi code=denied (không treo)', async () => {
    const { deps } = rig();
    deps.getUserMedia = async () => Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    await expect(createVoiceRecorder(deps).start()).rejects.toMatchObject({ code: 'denied' });
  });
  it('không có micro / không hỗ trợ', async () => {
    const { deps } = rig();
    deps.getUserMedia = async () => Promise.reject(Object.assign(new Error('x'), { name: 'NotFoundError' }));
    await expect(createVoiceRecorder(deps).start()).rejects.toMatchObject({ code: 'no_mic' });
    await expect(createVoiceRecorder({ ...deps, getUserMedia: undefined }).start()).rejects.toMatchObject({ code: 'unsupported' });
  });
});
