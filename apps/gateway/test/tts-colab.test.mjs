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
