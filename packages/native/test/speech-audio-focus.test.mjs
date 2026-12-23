import test from 'node:test';
import assert from 'node:assert/strict';

// Web Speech giả (đặt TRƯỚC khi nạp module): speak() chờ test điều khiển
let lastUtterance = null;
const synth = {
  getVoices: () => [{ lang: 'vi-VN' }],
  addEventListener() {},
  removeEventListener() {},
  cancel() {},
  speak(u) {
    lastUtterance = u;
  }
};
globalThis.window = { speechSynthesis: synth };
globalThis.SpeechSynthesisUtterance = class {
  constructor(text) {
    this.text = text;
  }
};

const { isAudioBusy } = await import('@vietlearning/shared/audio/focus');
const { getDeviceSpeech, setSpeechFallback } = await import('../dist/index.js');
const flush = () => new Promise((r) => setImmediate(r));

test('đang đọc ⇒ bận; đọc xong ⇒ hết bận', async () => {
  const p = getDeviceSpeech().speak('xin chào');
  await flush();
  assert.equal(isAudioBusy(), true);
  lastUtterance.onend();
  await p;
  assert.equal(isAudioBusy(), false);
});

test('lỗi khi đọc ⇒ hết bận', async () => {
  const p = getDeviceSpeech().speak('xin chào');
  await flush();
  lastUtterance.onerror({ error: 'synthesis-failed' });
  await assert.rejects(p);
  assert.equal(isAudioBusy(), false);
});

test('stop() giữa chừng ⇒ hết bận', async () => {
  const p = getDeviceSpeech().speak('xin chào');
  await flush();
  assert.equal(isAudioBusy(), true);
  await getDeviceSpeech().stop();
  lastUtterance.onerror({ error: 'canceled' });
  await assert.rejects(p);
  assert.equal(isAudioBusy(), false);
});

test('lượt mới thay lượt cũ ⇒ vẫn bận đúng một lần, xong lượt mới là hết bận', async () => {
  const p1 = getDeviceSpeech().speak('một');
  const interrupted = assert.rejects(p1, { code: 'interrupted' });
  await flush();
  const u1 = lastUtterance;
  const p2 = getDeviceSpeech().speak('hai');
  await flush();
  u1.onerror({ error: 'interrupted' });
  await interrupted;
  assert.equal(isAudioBusy(), true, 'lượt hai còn đang đọc');
  lastUtterance.onend();
  await p2;
  assert.equal(isAudioBusy(), false);
});

test('không có giọng tiếng Việt (ném lỗi sớm) ⇒ hết bận', async () => {
  synth.getVoices = () => [{ lang: 'en-US' }];
  await assert.rejects(getDeviceSpeech().speak('xin chào'));
  assert.equal(isAudioBusy(), false);
  synth.getVoices = () => [{ lang: 'vi-VN' }];
});

test('không giọng Việt: chuyển tốc độ và giữ điều phối tới khi dự phòng đọc xong', async (t) => {
  const getVoices = synth.getVoices;
  synth.getVoices = () => [{ lang: 'en-US' }];
  t.after(() => { synth.getVoices = getVoices; setSpeechFallback(null); });
  setSpeechFallback(async (text, { rate, signal }) => {
    assert.equal(text, 'xin chào');
    assert.equal(rate, 0.8);
    assert.equal(signal.aborted, false);
    assert.equal(isAudioBusy(), true);
  });
  await getDeviceSpeech().speak('xin chào', { rate: 0.8 });
  assert.equal(isAudioBusy(), false);
});

test('yêu cầu tiếng Anh chọn giọng Anh cùng ngôn ngữ và không dùng dự phòng tiếng Việt', async (t) => {
  const getVoices = synth.getVoices;
  t.after(() => { synth.getVoices = getVoices; setSpeechFallback(null); });
  const fallback = t.mock.fn(async () => {});
  setSpeechFallback(fallback);
  const speech = getDeviceSpeech();

  synth.getVoices = () => [{ lang: 'vi-VN' }, { lang: 'en-GB' }];
  const reading = speech.speak('Are you well?', { lang: 'en-US' });
  await flush();
  assert.equal(lastUtterance.lang, 'en-GB');
  lastUtterance.onend();
  await reading;

  synth.getVoices = () => [{ lang: 'vi-VN' }];
  assert.equal(await speech.isAvailable('en-US'), false);
  await assert.rejects(speech.speak('Are you well?', { lang: 'en-US' }), { code: 'unsupported' });
  assert.equal(fallback.mock.callCount(), 0);
});

test('lượt mới và stop hủy âm dự phòng đang đọc', async (t) => {
  const signals = [];
  delete window.speechSynthesis;
  t.after(() => { window.speechSynthesis = synth; setSpeechFallback(null); });
  setSpeechFallback((_, { signal }) => new Promise((_, reject) => {
    signals.push(signal);
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
  const speech = getDeviceSpeech();
  const first = assert.rejects(speech.speak('một'), { code: 'interrupted' });
  await flush();
  const second = assert.rejects(speech.speak('hai'), { code: 'interrupted' });
  await first;
  assert.equal(signals[0].aborted, true);
  await speech.stop();
  await second;
  assert.equal(signals[1].aborted, true);
  assert.equal(isAudioBusy(), false);
});

test('Web Speech không báo bắt đầu trong 2,5 giây ⇒ dùng dự phòng', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => setSpeechFallback(null));
  const fallback = t.mock.fn(async () => {});
  setSpeechFallback(fallback);
  const reading = getDeviceSpeech().speak('xin chào');
  await flush();
  t.mock.timers.tick(2499);
  assert.equal(fallback.mock.callCount(), 0);
  t.mock.timers.tick(1);
  await reading;
  assert.equal(fallback.mock.callCount(), 1);
});
