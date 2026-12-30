import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Giữ nguyên tắc: MỌI nguồn phát/thu âm báo vào điều phối (acquireAudio) để nhạc nền dừng.
 * Thêm nguồn mới ⇒ test này đỏ cho tới khi bọc nguồn và thêm vào danh sách trắng bên dưới.
 */
const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', '..');

const WRAPPED = [
  'packages/native/src/speech.ts', // Web Speech + TTS native
  'packages/audio-dsp/src/audio/AudioCaptureBridge.ts', // mọi thu âm
  'packages/exercises/src/audio/coursePlayer.ts', // âm bài học dựng sẵn
  'apps/mfe-conversation/src/call/useCall.ts', // cuộc gọi
  'apps/mfe-knowledge/src/services/speechSynthesis.ts', // giọng Gateway
  'apps/mfe-social/src/media/voiceRecorder.ts', // ghi tin thoại (Dự án 4)
  'apps/mfe-social/src/call/ringtone.ts', // báo cuộc gọi đến ở tiền cảnh, giữ loa tới khi dừng
  'apps/mfe-social/src/call/usePermissions.ts', // micro cuộc gọi bạn bè (Dự án 4, Task 15): holdCallAudio()
  'apps/mobile/src/call/nativeMedia.ts' // micro cuộc gọi của app React Native (bản làm thử)
];

// Hàm dự phòng đăng ký qua setSpeechFallback chạy dưới quyền giữ loa của speech.ts.
// Ngoài hàm đó, tệp chỉ phát một đoạn im lặng để mở khóa loa.
const SPEECH_FALLBACKS = new Map([
  ['apps/host-shell/src/audio/webSpeechFallback.ts', 'packages/native/src/speech.ts']
]);

/** Chính điều phối: nhạc nền/hiệu ứng tự phát, không phải nguồn cần báo. */
const COORDINATOR = ['packages/shared/src/audio/music.ts', 'packages/shared/src/audio/sfx.ts'];

/**
 * Trang giới thiệu (apps/landing) là trang tĩnh riêng, KHÔNG dùng @vietlearning/shared (kéo vào sẽ phá ngân sách 30 kB) và không có nhạc nền
 * của app để dừng. Âm thanh ở đó chỉ phát khi người dùng bấm, và nút tự dừng nguồn đang phát trước khi phát nguồn khác.
 *
 * Trang quản trị (apps/admin) là web riêng cho chủ app, không dùng @vietlearning/shared và không có nhạc nền để dừng.
 */
const SKIP_PREFIX = ['apps/landing/', 'apps/admin/'];

const PATTERN = /new Audio\(|speechSynthesis\.speak|\.speak\(u\)|getUserMedia\(\s*\{\s*audio|AudioWorkletNode\(/;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.turbo', 'android', 'e2e', 'test', 'coverage', '.claude', 'docs']);

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) yield p;
  }
}

const rel = (p) => relative(ROOT, p).split(sep).join('/');

test('không có nguồn phát/thu âm nào ngoài danh sách đã bọc', () => {
  const offenders = [];
  for (const top of ['apps', 'packages']) {
    for (const f of walk(join(ROOT, top))) {
      const r = rel(f);
      if (WRAPPED.includes(r) || SPEECH_FALLBACKS.has(r) || COORDINATOR.includes(r) || SKIP_PREFIX.some((p) => r.startsWith(p))) continue;
      if (PATTERN.test(readFileSync(f, 'utf8'))) offenders.push(r);
    }
  }
  assert.deepEqual(offenders, [], `nguồn âm chưa báo điều phối: ${offenders.join(', ')}`);
});

test('mỗi nguồn trong danh sách đã gọi acquireAudio', () => {
  for (const r of WRAPPED) {
    assert.match(readFileSync(join(ROOT, r), 'utf8'), /acquireAudio\(/, `${r} chưa gọi acquireAudio`);
  }
});

test('mỗi nguồn phát dự phòng đã đăng ký và có nơi giữ loa trong WRAPPED', () => {
  for (const [source, owner] of SPEECH_FALLBACKS) {
    assert.match(readFileSync(join(ROOT, source), 'utf8'), /\bsetSpeechFallback\(/, `${source} chưa gọi setSpeechFallback`);
    assert.ok(WRAPPED.includes(owner), `${owner} giữ loa cho ${source} nhưng thiếu trong WRAPPED`);
    assert.match(readFileSync(join(ROOT, owner), 'utf8'), /\bacquireAudio\(/, `${owner} chưa gọi acquireAudio`);
  }
});
