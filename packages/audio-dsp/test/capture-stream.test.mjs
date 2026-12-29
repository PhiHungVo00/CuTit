import test from 'node:test';
import assert from 'node:assert/strict';
import { WebAudioDriver } from '../dist/index.js';

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function fakeAudio(t, permission, worklet = Promise.resolve()) {
  const tracks = [{ stop: t.mock.fn() }];
  const stream = { getTracks: () => tracks };
  const getUserMedia = t.mock.fn(() => permission ?? Promise.resolve(stream));
  const port = { onmessage: null, close: t.mock.fn() };
  const close = t.mock.fn(async () => {});
  const connect = () => ({ connect });
  const globals = {
    navigator: { mediaDevices: { getUserMedia } },
    AudioContext: class {
      sampleRate = 48000;
      state = 'running';
      audioWorklet = { addModule: () => worklet };
      createMediaStreamSource = () => ({ connect });
      createGain = () => ({ gain: {}, connect });
      close = close;
    },
    AudioWorkletNode: class {
      port = port;
      connect = connect;
      disconnect() {}
    }
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name));
  }
  return { stream, tracks, getUserMedia, port, close };
}

test('streaming emits bounded 100ms blocks at 16kHz and enables speech processing', async (t) => {
  const { getUserMedia, port, tracks } = fakeAudio(t);
  const driver = new WebAudioDriver();
  const level = t.mock.fn();
  const chunk = t.mock.fn();
  await driver.start(level, chunk);
  assert.deepEqual(getUserMedia.mock.calls[0].arguments[0].audio, {
    channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true
  });
  const samples = new Float32Array(128).fill(0.5);
  for (let i = 0; i < 75; i++) port.onmessage({ data: { samples, rms: 0.5 } });
  assert.equal(chunk.mock.callCount(), 2);
  assert.equal(chunk.mock.calls[0].arguments[0].length, 1600);
  assert.equal(chunk.mock.calls[1].arguments[0][800], 0.5);
  assert.deepEqual(level.mock.calls.at(-1).arguments, [0.5, 200]);
  assert.equal((await driver.stop()).pcm.length, 0);
  assert.equal(tracks[0].stop.mock.callCount(), 1);
});

test('legacy capture still accumulates data with default pitch constraints', async (t) => {
  const { getUserMedia, port } = fakeAudio(t);
  const driver = new WebAudioDriver();
  await driver.start();
  port.onmessage({ data: { samples: new Float32Array(480), rms: 0 } });
  assert.equal((await driver.stop()).pcm.length, 160);
  assert.equal(getUserMedia.mock.calls[0].arguments[0].audio.echoCancellation, false);
});

test('cancel while awaiting permission immediately stops tracks granted later', async (t) => {
  const permission = deferred();
  const { stream, tracks, close } = fakeAudio(t, permission.promise);
  const driver = new WebAudioDriver();
  const start = driver.start(undefined, () => {});
  driver.cancel();
  permission.resolve(stream);
  await start;
  assert.equal(tracks[0].stop.mock.callCount(), 1);
  assert.equal(close.mock.callCount(), 0);
});

test('cancel during worklet setup stops tracks and closes the context immediately', async (t) => {
  const worklet = deferred();
  const { tracks, close, port } = fakeAudio(t, undefined, worklet.promise);
  const driver = new WebAudioDriver();
  const start = driver.start();
  await Promise.resolve();
  driver.cancel();
  assert.equal(tracks[0].stop.mock.callCount(), 1);
  assert.equal(close.mock.callCount(), 1);
  worklet.resolve();
  await start;
  assert.equal(port.onmessage, null);
});
