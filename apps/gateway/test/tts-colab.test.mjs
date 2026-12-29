import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeWav, readWavInfo } from '@vietlearning/audio-dsp';
import { FileAudioStore } from '../dist/services/tts/audioStore.js';
import { exportJobs, importResults } from '../dist/services/tts/colabBatch.js';

const tmp = () => mkdtemp(join(tmpdir(), 'becutit-colab-'));
const fakeWav = () => new Uint8Array(encodeWav(new Float32Array(2400).fill(0.1), 24000));
const never = async () => { throw new Error('không được gọi'); };
const tts = { name: 'x', model: 'm', voice: 'v', promptVersion: 'p', voiceFor: () => 'v', synthesize: never };
const texts = ['mẹ', 'Con chào ông bà, con đi học đây ạ, chiều con về.', 'bố ơi'];

test('xuất việc -> nhập kết quả: ghép vế, duyệt, manifest; nhập lại không đếm hai lần', async () => {
  const store = new FileAudioStore(await tmp());
  const dir = await tmp();
  const sources = [{ pack: 'u1', dialect: 'north', texts }];
  const jobs = await exportJobs({ sources, tts, store, maxTries: 4 });
  assert.equal(jobs.jobs.length, 3);
  assert.ok(jobs.jobs[1].parts.length > 1);
  assert.deepEqual(jobs.jobs.map((j) => j.pad), [true, false, true]);

  await writeFile(join(dir, 'jobs.json'), JSON.stringify(jobs));
  await mkdir(join(dir, 'wav'));
  const heard = [texts[0], texts[1], 'con mèo'];
  for (const j of jobs.jobs) for (let i = 0; i < j.parts.length; i++) await writeFile(join(dir, 'wav', `${j.key}-${i}.wav`), fakeWav());
  await writeFile(join(dir, 'results.jsonl'), jobs.jobs.map((j, i) => JSON.stringify({ key: j.key, heard: heard[i], seconds: 2 })).join('\n') + '\n{"key":');

  const run = () => importResults({ dir, tts, store, texts: () => texts });
  const first = await run();
  assert.deepEqual([first.ok, first.rejected, first.missing, first.averageSeconds], [2, 1, 0, 2]);
  const joined = await store.read(jobs.jobs[1].key);
  assert.ok(readWavInfo(joined).sampleRate === 24000 && joined.length > fakeWav().length);
  const pack = await store.readJson('packs/u1-north.json');
  assert.deepEqual(Object.keys(pack.items), [texts[0], texts[1]]);

  const again = await run();
  assert.deepEqual([again.ok, again.rejected, again.unchanged], [0, 0, 3]);
  const state = await store.readJson('state/u1-north.json');
  assert.equal(state[jobs.jobs[2].key].tries, 1);

  const next = await exportJobs({ sources, tts, store, maxTries: 4 });
  assert.deepEqual(next.jobs.map((j) => j.text), ['bố ơi']);
  const sample = await exportJobs({ sources, tts, store, maxTries: 4, sample: 5 });
  assert.equal(sample.jobs.length, 2);
});

test('vần trơ đọc dạng thêm sắc; gói khác không ghi đè tệp đã đạt; lô riêng không xóa câu cũ trong manifest', async () => {
  const store = new FileAudioStore(await tmp());
  const run = async (pack, list, heard) => {
    const dir = await tmp();
    const jobs = await exportJobs({ sources: [{ pack, dialect: 'north', texts: list }], tts, store, maxTries: 4 });
    await writeFile(join(dir, 'jobs.json'), JSON.stringify(jobs));
    await mkdir(join(dir, 'wav'));
    for (const j of jobs.jobs) for (let i = 0; i < j.parts.length; i++) await writeFile(join(dir, 'wav', `${j.key}-${i}.wav`), fakeWav());
    await writeFile(join(dir, 'results.jsonl'), jobs.jobs.map((j) => JSON.stringify({ key: j.key, heard, seconds: 1 })).join('\n'));
    return { jobs: jobs.jobs, sum: await importResults({ dir, tts, store, texts: () => list }) };
  };
  assert.deepEqual((await exportJobs({ sources: [{ pack: 'u1', dialect: 'north', texts: ['ât'] }], tts, store, maxTries: 4 })).jobs[0].parts, ['ất']);

  const first = await run('u1', ['con chào mẹ'], 'con chào mẹ');
  const other = await run('u2', ['con chào mẹ'], 'con mèo');
  assert.deepEqual([other.sum.rejected, other.sum.unchanged], [0, 1]);
  assert.equal((await store.readJson('state/u2-north.json'))[first.jobs[0].key].status, 'ok');

  await run('u1', ['bố ơi'], 'bố ơi');
  assert.deepEqual(Object.keys((await store.readJson('packs/u1-north.json')).items).sort(), ['bố ơi', 'con chào mẹ']);
});
