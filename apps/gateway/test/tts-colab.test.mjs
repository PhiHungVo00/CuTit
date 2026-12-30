import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, rm, stat } from 'node:fs/promises';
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


async function isolatedBatch(t, sources) {
  const root = await tmp();
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new FileAudioStore(join(root, 'store'));
  const dir = join(root, 'batch');
  await mkdir(join(dir, 'wav'), { recursive: true });
  const jobs = await exportJobs({ sources, tts, store, maxTries: 1 });
  const list = (pack, dialect) => sources.find(s => s.pack === pack && s.dialect === dialect)?.texts ?? [];
  return { store, dir, jobs, list, run: (current = list) => importResults({ dir, tts, store, texts: current }) };
}

async function writeBatch(dir, batch, audioFor, transcriptFor = j => ({ key: j.key, heard: j.text, seconds: 1 })) {
  await writeFile(join(dir, 'jobs.json'), JSON.stringify(batch));
  for (const j of batch.jobs) for (let i = 0; i < j.parts.length; i++) {
    await writeFile(join(dir, 'wav', `${j.key}-${i}.wav`), audioFor(j, i));
  }
  await writeFile(join(dir, 'results.jsonl'), batch.jobs.map(j => JSON.stringify(transcriptFor(j))).join('\n'));
}

test('Colab import validates every new WAV part before status, writes or manifest; valid low-level audio preserved', async t => {
  const long = texts[1];
  const phrases = ['rẽ trái', 'mẹ', 'bố ơi', 'chào bạn', 'đi học', 'ở mô', long, 'xin chào'];
  const x = await isolatedBatch(t, [{ pack: 'chung', dialect: 'central', texts: phrases }]);
  const silent = new Uint8Array(encodeWav(new Float32Array(2400), 24000));
  const tiny = new Uint8Array(encodeWav(Float32Array.of(.1), 24000));
  const badRate = new Uint8Array(encodeWav(new Float32Array(2400).fill(.1), 16000));
  const badAlign = Buffer.from(fakeWav()); badAlign.writeUInt16LE(4, 32);
  const truncated = Buffer.from(fakeWav()).subarray(0, -2); truncated.writeUInt32LE(truncated.length - 8, 4);
  // One nonzero LSB, two frames: no subjective amplitude or accent grading.
  const quiet = Buffer.from(encodeWav(new Float32Array(2), 24000)); quiet.writeInt16LE(1, 44);
  await writeBatch(x.dir, x.jobs, (j, i) => {
    if (j.text === 'rẽ trái') return Buffer.alloc(100, 0x78); // not WAV, even though nonempty
    if (j.text === 'mẹ') return silent;
    if (j.text === 'bố ơi') return tiny;
    if (j.text === 'chào bạn') return badRate;
    if (j.text === 'đi học') return badAlign;
    if (j.text === 'ở mô') return truncated;
    if (j.text === long && i === 1) return silent; // concatenating would hide a missing spoken clause
    return j.text === 'xin chào' ? quiet : fakeWav();
  });
  const summary = await x.run();
  assert.deepEqual([summary.ok, summary.rejected, summary.unchanged, summary.missing], [1, 0, 0, 7]);
  const state = await x.store.readJson('state/chung-central.json');
  const manifest = await x.store.readJson('packs/chung-central.json');
  assert.deepEqual(Object.keys(manifest.items), ['xin chào']);
  for (const j of x.jobs.jobs) {
    if (j.text === 'xin chào') {
      assert.equal(state[j.key].status, 'ok');
      assert.deepEqual(await x.store.read(j.key), quiet);
    } else {
      assert.equal(state[j.key], undefined);
      assert.equal(await x.store.read(j.key), null);
    }
  }
});

test('Colab invalid incoming WAV or malformed transcript leaves a previously accepted artifact and map unchanged', async t => {
  const x = await isolatedBatch(t, [{ pack: 'chung', dialect: 'south', texts: ['rẽ trái'] }]);
  await writeBatch(x.dir, x.jobs, fakeWav);
  assert.equal((await x.run()).ok, 1);
  const key = x.jobs.jobs[0].key;
  const old = await x.store.read(key);
  const oldState = await x.store.readJson('state/chung-south.json');
  const oldMap = await x.store.readJson('packs/chung-south.json');
  await writeBatch(x.dir, x.jobs, () => Buffer.alloc(100, 0x78));
  const badWav = await x.run(); assert.equal(badWav.missing, 1); assert.equal(badWav.ok, 0);
  await writeBatch(x.dir, x.jobs, fakeWav, j => ({ key: j.key, heard: { invalid: true }, seconds: 1 }));
  const badTranscript = await x.run(); assert.equal(badTranscript.missing, 1); assert.equal(badTranscript.ok, 0);
  await writeBatch(x.dir, x.jobs, fakeWav, j => ({ key: j.key, heard: j.text, seconds: '1' }));
  const badDuration = await x.run(); assert.equal(badDuration.missing, 1); assert.equal(badDuration.ok, 0);
  assert.deepEqual(await x.store.read(key), old);
  assert.deepEqual(await x.store.readJson('state/chung-south.json'), oldState);
  assert.deepEqual(await x.store.readJson('packs/chung-south.json'), oldMap);
});

test('Colab entire batch metadata is preflighted against exact current exporter scope before any store write', async t => {
  const sources = [{ pack: 'chung', dialect: 'central', texts: ['rẽ trái', 'ở mô'] }];
  const mutations = [
    b => ({ ...b, model: 'unapproved-model' }),
    b => ({ ...b, version: 2 }),
    b => ({ ...b, jobs: [b.jobs[0], { ...b.jobs[1], voice: 'unapproved-voice' }] }),
    b => ({ ...b, jobs: [b.jobs[0], { ...b.jobs[1], parts: ['unrelated fixture'] }] }),
    b => ({ ...b, jobs: [b.jobs[0], { ...b.jobs[1], pad: false }] }),
    b => ({ ...b, jobs: [b.jobs[0], { ...b.jobs[1], dialect: 'south' }] }),
    b => ({ ...b, jobs: [b.jobs[0], { ...b.jobs[1], pack: '../qa-fixture' }] }), // confined to temp store root
    b => ({ ...b, jobs: [b.jobs[0], { ...b.jobs[1], pack: 'unknown-pack' }] }),
    b => ({ ...b, jobs: [b.jobs[0], b.jobs[0]] }),
  ];
  for (const change of mutations) {
    const x = await isolatedBatch(t, sources);
    await writeBatch(x.dir, change(x.jobs), fakeWav);
    await assert.rejects(x.run());
    for (const j of x.jobs.jobs) assert.equal(await x.store.read(j.key), null);
    assert.equal(await x.store.readJson('state/chung-central.json'), null);
    assert.equal(await x.store.readJson('packs/chung-central.json'), null);
    // Verify malformed pack could not create a state file outside /state even within the isolated store root.
    assert.equal(await stat(join(x.store.dir, 'qa-fixture-central.json')).then(() => true, () => false), false);
  }
  const x = await isolatedBatch(t, sources);
  await writeBatch(x.dir, x.jobs, fakeWav);
  await assert.rejects(x.run(() => ['rẽ trái'])); // second job no longer in current explicitly selected texts
  for (const j of x.jobs.jobs) assert.equal(await x.store.read(j.key), null);
  assert.equal(await x.store.readJson('state/chung-central.json'), null);
});
