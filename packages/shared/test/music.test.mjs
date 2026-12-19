import test from 'node:test';
import assert from 'node:assert/strict';

// ---- giả lập trình duyệt, đặt TRƯỚC khi nạp module ----
const audios = [];
let playImpl = () => Promise.resolve();
class FakeAudio {
  constructor(src) {
    this.src = src ?? '';
    this.volume = 1;
    this.loop = false;
    this.paused = true;
    this.playCalls = 0;
    this.readyState = 4;
    this.currentTime = 0;
    this.listeners = {};
    audios.push(this);
  }
  addEventListener(type, cb) {
    this.listeners[type] = cb;
  }
  play() {
    this.playCalls++;
    return playImpl().then((v) => {
      this.paused = false;
      return v;
    });
  }
  pause() {
    this.paused = true;
  }
}
globalThis.Audio = FakeAudio;

const sources = [];
let decodeCalls = 0;
let ctxCount = 0;
class FakeAudioContext {
  constructor() {
    ctxCount++;
    this.state = 'running';
    this.destination = {};
  }
  resume() {
    return Promise.resolve();
  }
  createGain() {
    return { gain: { value: 1 }, connect() {} };
  }
  createBufferSource() {
    const s = {
      buffer: null,
      connect() {},
      start() {
        this.started = true;
      }
    };
    sources.push(s);
    return s;
  }
  decodeAudioData() {
    decodeCalls++;
    return Promise.resolve({ duration: 0.3 });
  }
}
globalThis.AudioContext = FakeAudioContext;
globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });

const docListeners = new Map();
globalThis.document = {
  visibilityState: 'visible',
  addEventListener: (t, cb) => docListeners.set(t, cb),
  removeEventListener: () => {}
};

const { configureAudio, music, acquireAudio, unlockAudio, playSfx, haptic } = await import('../dist/audio/index.js');

const SETTINGS = { sfx: true, haptics: true, music: true, musicTrack: 'sang-lang', musicVolume: 0.5 };
let settings = { ...SETTINGS };
const flush = () => new Promise((r) => setImmediate(r));

function setup(t, patch = {}, env) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: new Date(2026, 10, 20, 9, 0).getTime() });
  audios.length = 0;
  sources.length = 0;
  playImpl = () => Promise.resolve();
  settings = { ...SETTINGS, ...patch };
  document.visibilityState = 'visible';
  configureAudio(() => settings, env);
}

test('nhạc đang phát + acquire record ⇒ volume về 0 rồi pause trong 300 ms; release ⇒ play lại sau 1000 ms', async (t) => {
  setup(t);
  music.start();
  await flush();
  const a = audios[0];
  assert.equal(a.playCalls, 1);
  assert.equal(a.loop, true);
  assert.equal(a.volume, 0.5);

  const release = acquireAudio('record');
  t.mock.timers.tick(300);
  assert.equal(a.volume, 0);
  assert.equal(a.paused, true);

  release();
  t.mock.timers.tick(999);
  await flush();
  assert.equal(a.playCalls, 1, 'chưa phát lại trước 1000 ms');
  t.mock.timers.tick(1);
  await flush();
  assert.equal(a.playCalls, 2);
  assert.equal(a.volume, 0.5, 'phát lại ở âm lượng cài đặt');
  music.stop();
});

test('release rồi acquire lại trong 1000 ms ⇒ không phát lại giữa chừng', async (t) => {
  setup(t);
  music.start();
  await flush();
  const a = audios[0];
  acquireAudio('speech')();
  t.mock.timers.tick(500);
  const r2 = acquireAudio('record');
  t.mock.timers.tick(5000);
  await flush();
  assert.equal(a.playCalls, 1);
  assert.equal(a.paused, true);
  r2();
  music.stop();
});

test('play() bị từ chối (NotAllowedError) ⇒ không ném, không thử lại cho tới unlockAudio()', async (t) => {
  setup(t);
  playImpl = () => Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
  music.start();
  await flush();
  const a = audios[0];
  assert.equal(a.playCalls, 1);
  acquireAudio('speech')();
  t.mock.timers.tick(5000);
  await flush();
  assert.equal(a.playCalls, 1, 'không phát dồn sau khi hết bận');

  playImpl = () => Promise.resolve();
  unlockAudio();
  await flush();
  assert.equal(a.playCalls, 2);
  music.stop();
});

test("setTrack('rotate') lúc 13:00 ⇒ src chứa chieu-dong", async (t) => {
  setup(t, { musicTrack: 'rotate' });
  t.mock.timers.setTime(new Date(2026, 10, 20, 13, 0).getTime());
  music.start();
  await flush();
  assert.match(audios[0].src, /chieu-dong/);
  music.setTrack('sang-lang');
  assert.match(audios[0].src, /sang-lang/);
  music.setTrack('rotate');
  assert.match(audios[0].src, /chieu-dong/);
  music.stop();
});

test('music tắt trong cài đặt ⇒ start() không tạo nguồn phát', async (t) => {
  setup(t, { music: false });
  music.start();
  await flush();
  assert.equal(audios.length, 0);
});

test('máy đang im lặng (env.isSilent) ⇒ nhạc vẫn phát theo âm lượng media, không hỏi isSilent', async (t) => {
  let silentCalls = 0;
  setup(t, {}, {
    isSilent: async () => { silentCalls++; return true; },
    isMusicActive: async () => false
  });
  music.start();
  await flush();
  assert.equal(audios[0]?.playCalls, 1);
  assert.equal(audios[0]?.volume, 0.5);
  assert.equal(silentCalls, 0);
  music.stop();
});

test('app khác đang phát nhạc (env.isMusicActive) ⇒ nhạc không phát, chỉ thử lại có giới hạn', async (t) => {
  let calls = 0;
  setup(t, {}, { isMusicActive: async () => { calls++; return true; } });
  music.start();
  await flush();
  for (let i = 0; i < 5; i++) {
    t.mock.timers.tick(500);
    await flush();
  }
  assert.equal(audios.length, 0);
  assert.equal(calls, 4);
  music.stop();
});

test('âm hiệu ứng ngắn của chính app làm isMusicActive=true ⇒ thử lại rồi vẫn phát nhạc', async (t) => {
  let active = true;
  setup(t, {}, { isMusicActive: async () => active });
  music.start();
  await flush();
  assert.equal(audios.length, 0);
  active = false;
  t.mock.timers.tick(500);
  await flush();
  assert.equal(audios.length, 1);
  assert.equal(audios[0].playCalls, 1);
  music.stop();
});

test('mở app khi đang ở nền (data-app-background) ⇒ chưa phát; hiện lại mới phát', async (t) => {
  setup(t);
  try {
    document.documentElement = { hasAttribute: (name) => name === 'data-app-background' };
    music.start();
    await flush();
    assert.equal(audios.every((a) => a.playCalls === 0), true);
    document.documentElement = { hasAttribute: () => false };
    docListeners.get('becutit:app-visibility')();
    await flush();
    assert.equal(audios[0]?.playCalls, 1);
    music.stop();
  } finally {
    delete document.documentElement;
  }
});

test('onFocusLost ⇒ nhạc dừng và không tự phát lại tới unlockAudio()', async (t) => {
  let lost = () => {};
  setup(t, {}, {
    onFocusLost: (cb) => {
      lost = cb;
      return () => {};
    }
  });
  music.start();
  await flush();
  const a = audios[0];
  lost();
  assert.equal(a.paused, true);
  acquireAudio('speech')();
  t.mock.timers.tick(5000);
  await flush();
  assert.equal(a.playCalls, 1);
  unlockAudio();
  await flush();
  assert.equal(a.playCalls, 2);
  music.stop();
});

test('trang bị ẩn ⇒ pause; hiện lại ⇒ phát lại', async (t) => {
  setup(t);
  music.start();
  await flush();
  const a = audios[0];
  document.visibilityState = 'hidden';
  docListeners.get('visibilitychange')();
  assert.equal(a.paused, true);
  document.visibilityState = 'visible';
  docListeners.get('visibilitychange')();
  await flush();
  assert.equal(a.playCalls, 2);
  music.stop();
});

test('setVolume kẹp 0..1 và áp lên nguồn đang phát', async (t) => {
  setup(t);
  music.start();
  await flush();
  music.setVolume(2);
  assert.equal(audios[0].volume, 1);
  music.setVolume(-1);
  assert.equal(audios[0].volume, 0);
  music.stop();
});

const sfxAudios = () => audios.filter((a) => a.src.includes('/sfx/'));

test('sfx=false ⇒ playSfx không tạo phần tử, không phát', async (t) => {
  setup(t, { sfx: false, music: false });
  playSfx('cham-nut');
  await flush();
  assert.equal(sfxAudios().length, 0);
});

test('sfx=true ⇒ playSfx phát đúng một lần; đang thu âm ⇒ im', async (t) => {
  setup(t, { music: false });
  playSfx('dung');
  await flush();
  assert.equal(sfxAudios().length, 1);
  assert.equal(sfxAudios()[0].playCalls, 1);

  const release = acquireAudio('record');
  playSfx('dung');
  await flush();
  assert.equal(sfxAudios()[0].playCalls, 1, 'không phát hiệu ứng khi đang thu âm');
  release();
});

test('đường nóng: playSfx/unlockAudio không tạo AudioContext và không chờ tải (tệp chưa sẵn ⇒ đăng ký canplay, không chặn)', async (t) => {
  setup(t, { music: false });
  const ctxBefore = ctxCount;
  const orig = FakeAudio.prototype.play;
  // tệp chưa tải xong: handler trả về ngay, chưa phát
  const Real = globalThis.Audio;
  globalThis.Audio = class extends FakeAudio {
    constructor(src) {
      super(src);
      this.readyState = 0;
    }
  };
  playSfx('sai');
  unlockAudio();
  assert.equal(ctxCount, ctxBefore, 'không tạo AudioContext (tốn ~220 ms ở lần đầu trên máy yếu)');
  const el = audios.find((a) => a.src.includes('/sai.'));
  assert.equal(el.playCalls, 0, 'chưa tải xong ⇒ chưa phát, handler không chờ');
  assert.ok(el.listeners.canplay, 'phát sau khi tải xong');
  // tải xong lúc đang thu âm ⇒ không phát
  const release = acquireAudio('record');
  el.listeners.canplay();
  assert.equal(el.playCalls, 0);
  release();
  el.listeners.canplay();
  assert.equal(el.playCalls, 1);
  globalThis.Audio = Real;
  void orig;
});

test('haptic: rung đúng mẫu; tắt cài đặt hoặc không hỗ trợ ⇒ no-op', (t) => {
  setup(t);
  const calls = [];
  Object.defineProperty(globalThis, 'navigator', { value: { vibrate: (p) => calls.push(p) }, configurable: true });
  haptic('nhe');
  haptic('thanh-cong');
  haptic('loi');
  assert.deepEqual(calls, [10, [10, 40, 10], 30]);
  settings = { ...settings, haptics: false };
  haptic('nhe');
  assert.equal(calls.length, 3);
  settings = { ...settings, haptics: true };
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  assert.doesNotThrow(() => haptic('nhe'));
});

for (const interruptedBy of ['công tắc', 'trang bị ẩn', 'đổi phiên']) {
  test(`play đang chờ mà bị ngắt bởi ${interruptedBy}: AbortError cũ không khóa lần phát hợp lệ sau`, async (t) => {
    setup(t);
    let abort;
    playImpl = () => new Promise((_ok, fail) => { abort = fail; });
    music.start();
    const a = audios[0];
    assert.equal(a.playCalls, 1);
    if (interruptedBy === 'công tắc') {
      settings.music = false;
      music.stop();
      music.start();
      assert.equal(a.playCalls, 1, 'đang tắt nhạc');
    } else if (interruptedBy === 'trang bị ẩn') {
      document.visibilityState = 'hidden';
      docListeners.get('visibilitychange')();
    } else {
      configureAudio(() => settings);
    }
    abort(Object.assign(new Error('play bị hủy do pause'), { name: 'AbortError' }));
    await flush();
    assert.equal(a.paused, true, 'không phát đến khi khôi phục');
    playImpl = () => Promise.resolve();
    if (interruptedBy === 'trang bị ẩn') {
      document.visibilityState = 'visible';
      docListeners.get('visibilitychange')();
    } else {
      settings.music = true;
      music.start();
    }
    await flush();
    assert.equal(audios.at(-1).paused, false, 'phát lại sau khi khôi phục');
    music.stop();
  });
}

test('lần phát lỗi đến muộn không thể đánh dấu lần phát sau là bị chặn', async (t) => {
  setup(t);
  let abort;
  playImpl = () => new Promise((_ok, fail) => { abort = fail; });
  music.start();
  music.stop();
  playImpl = () => Promise.resolve();
  music.start();
  const a = audios[0];
  abort(Object.assign(new Error('play bị hủy do pause'), { name: 'AbortError' }));
  await flush();
  assert.equal(a.paused, false);
  document.visibilityState = 'hidden';
  docListeners.get('visibilitychange')();
  document.visibilityState = 'visible';
  docListeners.get('visibilitychange')();
  await flush();
  assert.equal(a.playCalls, 3, 'lần phát mới chưa bị lỗi cũ khóa sau khi trở lại');
  music.stop();
});

test('Android Home khi WebView vẫn visible: nhả loa sau chuông không làm nhạc bật dưới nền', async (t) => {
  setup(t);
  music.start();
  await flush();
  const a = audios[0];
  const release = acquireAudio('call');
  try {
    document.documentElement = { hasAttribute: (name) => name === 'data-app-background' };
    docListeners.get('becutit:app-visibility')();
    release();
    t.mock.timers.tick(2000);
    assert.equal(a.paused, true);
    assert.equal(a.playCalls, 1);
  } finally {
    release();
    delete document.documentElement;
  }
  docListeners.get('becutit:app-visibility')();
  assert.equal(a.playCalls, 2);
});
