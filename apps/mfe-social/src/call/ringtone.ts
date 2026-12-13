import { acquireAudio } from '@vietlearning/shared/audio/focus';

/**
 * Tiếng chuông cuộc gọi đến khi app đang mở (lỗi #7 thử điện thoại thật: lời mời hiện ra mà không có tiếng).
 * Tổng hợp bằng WebAudio (hai âm 440 + 480 Hz như chuông điện thoại, hai hồi ngắn mỗi 3 giây), không cần tệp âm thanh
 * nên không thêm tài nguyên hay giấy phép. Rung cùng nhịp. Nhạc nền hạ xuống suốt lúc đổ chuông (`acquireAudio`).
 * App đóng/ở nền thì thông báo đẩy của hệ thống lo phần chuông (PR #151), không qua đây.
 */
const CYCLE_MS = 3_000;
const BURSTS: readonly [number, number][] = [
  [0, 0.4],
  [0.6, 1.0]
];
const VIBRATE: number[] = [400, 200, 400];

type Ctx = Pick<AudioContext, 'currentTime' | 'destination' | 'state' | 'resume' | 'close' | 'createGain' | 'createOscillator'>;
export interface RingDeps {
  createContext?: () => Ctx | null;
  vibrate?: (pattern: number | number[]) => unknown;
}

const defaultContext = (): Ctx | null => {
  const C = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
  if (!C) return null;
  try {
    return new C();
  } catch {
    return null;
  }
};
const defaultVibrate = (p: number | number[]) => {
  const nav = (globalThis as { navigator?: { vibrate?: (p: number | number[]) => boolean } }).navigator;
  return typeof nav?.vibrate === 'function' ? nav.vibrate(p) : false;
};

/** Bắt đầu đổ chuông; trả hàm tắt (gọi lặp vô hại). */
export function startRingtone(deps: RingDeps = {}): () => void {
  const vibrate = deps.vibrate ?? defaultVibrate;
  const release = acquireAudio('call');
  let ctx: Ctx | null = null;
  try {
    ctx = (deps.createContext ?? defaultContext)();
    if (ctx && ctx.state === 'suspended') void Promise.resolve(ctx.resume()).catch(() => undefined);
  } catch {
    ctx = null;
  }

  const ringOnce = () => {
    try {
      vibrate(VIBRATE);
    } catch {
      /* máy không rung được */
    }
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + 0.05;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(ctx.destination);
      for (const [a, b] of BURSTS) {
        gain.gain.setValueAtTime(0, t0 + a);
        gain.gain.linearRampToValueAtTime(0.18, t0 + a + 0.02);
        gain.gain.setValueAtTime(0.18, t0 + b - 0.02);
        gain.gain.linearRampToValueAtTime(0, t0 + b);
      }
      for (const hz of [440, 480]) {
        const o = ctx.createOscillator();
        o.frequency.value = hz;
        o.connect(gain);
        o.start(t0);
        o.stop(t0 + BURSTS[BURSTS.length - 1]![1] + 0.05);
      }
    } catch {
      /* phát lỗi: vẫn còn rung và màn gọi đến */
    }
  };

  ringOnce();
  let timer: ReturnType<typeof setInterval> | null = setInterval(ringOnce, CYCLE_MS);
  return () => {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
    try {
      vibrate(0);
    } catch {
      /* bỏ qua */
    }
    if (ctx) void Promise.resolve(ctx.close()).catch(() => undefined);
    ctx = null;
    release();
  };
}
