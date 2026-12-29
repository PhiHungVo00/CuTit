import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const jsCode = readFileSync(new URL('../public/google-callback.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../public/google-callback.html', import.meta.url), 'utf8');

/** Chạy script quay về với các đối tượng trình duyệt giả */
function runCallback(hash, pathname = '/google-callback.html') {
  const trace = [];
  const messages = [];
  const channelNames = [];
  const closedChannels = [];
  const replaceCalls = [];
  const location = { hash, pathname };
  let hashAtPost;
  let windowClosed = 0;
  const history = {
    replaceState(...args) {
      trace.push('replaceState');
      replaceCalls.push(args);
      location.hash = '';
    }
  };
  class FakeBroadcastChannel {
    constructor(name) {
      this.name = name;
      channelNames.push(name);
      trace.push('channel');
    }
    postMessage(message) {
      trace.push('postMessage');
      hashAtPost = location.hash;
      // Đối tượng tạo trong vm có prototype khác nên deepEqual chặt báo lệch.
      messages.push({ ...message });
    }
    close() {
      trace.push('close');
      closedChannels.push(this);
    }
  }
  const window = {
    close() {
      trace.push('window.close');
      windowClosed++;
    }
  };
  vm.runInNewContext(jsCode, { location, history, BroadcastChannel: FakeBroadcastChannel, window, URLSearchParams });
  return { trace, messages, channelNames, closedChannels, replaceCalls, hashAtPost, windowClosed, location };
}

test('gửi đúng state và idToken qua BroadcastChannel rồi đóng channel, đóng cửa sổ', () => {
  const r = runCallback('#state=xyz&id_token=id-token-abc');
  assert.deepEqual(r.replaceCalls, [[null, '', '/google-callback.html']]);
  assert.deepEqual(r.channelNames, ['becutit-google']);
  assert.deepEqual(r.messages, [{ state: 'xyz', idToken: 'id-token-abc', error: undefined }]);
  assert.equal(r.closedChannels.length, 1);
  assert.equal(r.windowClosed, 1);
});

test('xóa fragment khỏi lịch sử trước khi gửi token', () => {
  const r = runCallback('#state=s1&id_token=t1');
  assert.equal(r.location.hash, '');
  assert.equal(r.hashAtPost, '');
  assert.ok(r.trace.indexOf('replaceState') < r.trace.indexOf('postMessage'));
});

test('chuyển lỗi access_denied kèm state', () => {
  const r = runCallback('#state=xyz&error=access_denied');
  assert.deepEqual(r.messages, [{ state: 'xyz', idToken: undefined, error: 'access_denied' }]);
  assert.equal(r.closedChannels.length, 1);
  assert.equal(r.windowClosed, 1);
});

test('không có state thì không gửi gì nhưng vẫn đóng cửa sổ', () => {
  const r = runCallback('#id_token=bi-bo');
  assert.deepEqual(r.replaceCalls, [[null, '', '/google-callback.html']]);
  assert.equal(r.channelNames.length, 0);
  assert.equal(r.messages.length, 0);
  assert.equal(r.closedChannels.length, 0);
  assert.equal(r.windowClosed, 1);
});

test('HTML không có script nội tuyến và nạp đúng /google-callback.js', () => {
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/);
  assert.match(html, /<script src="\/google-callback\.js"><\/script>/);
});
