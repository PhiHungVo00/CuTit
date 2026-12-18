import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeWav, toneVerdict } from '@vietlearning/audio-dsp';
import { xpScore } from '../dist/services/social/verifiedXpPlan.js';
import { gradeVerifiedTone } from '../dist/services/social/verifiedXpTone.js';

test('XP uses only Gateway evidence on speech slots; absence gets zero; submitted claims fail', () => {
  const plan = [{ kind: 'objective', grade: a => a === 'đúng' }, { kind: 'speak', text: 'Xin chào' }, { kind: 'tone', tone: 'ngang' }];
  assert.equal(xpScore('lesson', plan, ['đúng', null, null], { 1: true, 2: true }), 25);
  assert.equal(xpScore('lesson', plan, ['đúng', null, null], {}), 13);
  assert.equal(xpScore('lesson', plan, ['đúng', 'true', null], { 1: true }), null);
  assert.equal(xpScore('lesson', plan, ['đúng', null, null, 'extra'], {}), null);
});

test('tone is scored from synthetic WAV, the input is erased even when invalid', () => {
  const sampleRate = 16000;
  const pcm = Float32Array.from({ length: sampleRate }, (_, i) => Math.sin(2 * Math.PI * 190 * i / sampleRate) * 0.6);
  const wav = new Uint8Array(encodeWav(pcm, sampleRate));
  const passed = (score, closest) => toneVerdict(score, closest) !== 'bad';
  assert.equal(gradeVerifiedTone(wav, 'ngang', passed), true);
  assert.equal(wav.some(Boolean), false);
  const bad = new Uint8Array([1, 2, 3]);
  assert.equal(gradeVerifiedTone(bad, 'ngang', passed), undefined);
  assert.deepEqual([...bad], [0, 0, 0]);
});
