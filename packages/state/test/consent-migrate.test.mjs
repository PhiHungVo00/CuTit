import test from 'node:test';
import assert from 'node:assert/strict';

const data = new Map();
globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };

for (const version of [1, 2]) test(`Bản lưu ${version}: bỏ đồng ý giọng nói một lần, giữ mọi dữ liệu khác`, async () => {
  data.set('becutit.learner', JSON.stringify({ version, state: {
    profile: { onboarded: true, level: 3 }, preferences: { speed: 1.5 }, activity: { '2026-12-18': 600 },
    srs: { a: { itemRef: 'a' } }, attempts: [{ skill: 'tone', correct: true, at: '2026-12-18T00:00:00.000Z' }],
    consents: { voice: true, camera: true, 'ai:v2': true }
  } }));
  const { learnerStore } = await import('../dist/index.js');
  await learnerStore.persist.rehydrate();
  assert.equal(JSON.parse(data.get('becutit.learner')).version, 3);
  const s = learnerStore.getState();
  assert.deepEqual(s.consents, { camera: true, 'ai:v2': true });
  assert.equal(s.profile.level, 3);
  assert.equal(s.preferences.speed, 1.5);
  assert.equal(s.activity['2026-12-18'], 600);
  assert.equal(s.attempts.length, 1);
  assert.ok(s.srs.a);
  s.giveConsent('voice');
  await learnerStore.persist.rehydrate();
  assert.equal(learnerStore.getState().consents.voice, true, 'đồng ý lại rồi thì không hỏi nữa');
});
