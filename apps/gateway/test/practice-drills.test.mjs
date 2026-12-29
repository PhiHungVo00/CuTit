import test from 'node:test';
import assert from 'node:assert/strict';
import { BUNDLED, PitchReferenceFlyweight } from '@vietlearning/content';
import { schema } from '../dist/db/client.js';
import { buildDrills, gradeDrill } from '../dist/services/practice/drills.js';
import { makeApp, testDbProvider } from './helpers.mjs';

const word = (id, vi, en, extra = {}) => ({ id, vi, en, reviewed: true, ...extra });
const words = [
  word('w1', 'xin chào', 'hello'), word('w2', 'cảm ơn', 'thank you'), word('w3', 'chợ', 'market'), word('w4', 'cá', 'fish'),
  word('w5', 'bắp', 'corn'), word('w6', 'ngô', 'corn'), word('w7', 'nháp', 'draft', { reviewed: false }),
];

test('đề chỉ dùng từ đã duyệt, không có hai lựa chọn cùng nghĩa', () => {
  const drills = buildDrills(words, 'quiz', 10);
  assert.deepEqual(drills.map((d) => d.id).sort(), ['quiz:w1', 'quiz:w2', 'quiz:w3', 'quiz:w4']);
  for (const d of drills) {
    assert.equal(new Set(d.options).size, 4);
    assert.equal(d.options[d.correctIndex], words.find((w) => `quiz:${w.id}` === d.id).en);
    assert.ok(!d.options.includes('corn') && !d.options.includes('draft'));
  }
  assert.deepEqual(buildDrills(words.slice(0, 3), 'quiz', 5), [], 'thiếu lựa chọn thì không ra đề');
  assert.equal(buildDrills(words, 'fill', 2).length, 2);
});

test('chấm theo từ thật: đúng, sai, chữ hoa và Unicode dạng rời; mã lạ trả null', () => {
  assert.equal(gradeDrill(words, 'quiz:w3', 'market').correct, true);
  assert.equal(gradeDrill(words, 'quiz:w3', 'fish').correct, false);
  assert.match(gradeDrill(words, 'quiz:w3', 'fish').feedback, /market/);
  assert.equal(gradeDrill(words, 'fill:w2', '  Cảm  ơn '.normalize('NFD')).correct, true);
  assert.equal(gradeDrill(words, 'fill:w2', 'cam on').correct, false, 'thiếu dấu là chữ khác');
  for (const id of ['drill-1', 'quiz:w7', 'quiz:w5', 'quiz:khong-co', 'listen:w1']) assert.equal(gradeDrill(words, id, 'x'), null, id);
});

test('/v1/practice/generate và /grade khớp nhau, đọc bản phát hành mới nhất; dạng làm trên máy thì báo rõ', async () => {
  const db = testDbProvider();
  const app = await makeApp({ AUTH_REQUIRED: 'false' }, { db });
  const post = (url, payload) => app.inject({ method: 'POST', url: `/v1/practice/${url}`, payload });
  try {
    const drills = (await post('generate', { type: 'quiz', count: 5 })).json();
    assert.equal(drills.length, 5);
    for (const d of drills) {
      assert.equal((await post('grade', { drillId: d.id, userAnswer: d.options[d.correctIndex] })).json().correct, true);
      assert.equal((await post('grade', { drillId: d.id, userAnswer: d.options[(d.correctIndex + 1) % 4] })).json().correct, false);
    }
    const listen = await post('generate', { type: 'listen' });
    assert.equal(listen.statusCode, 422);
    assert.equal(listen.json().error, 'drill_type_unavailable');
    assert.equal((await post('grade', { drillId: 'drill-1', userAnswer: 'x' })).statusCode, 404);

    await (await db.get()).insert(schema.contentReleases).values({
      version: 1, publishedAt: new Date('2026-12-27T00:00:00Z'), publishedBy: null, rolledBackFrom: null,
      manifest: { version: 1, publishedAt: '2026-12-27T00:00:00.000Z', units: {}, shared: { hash: 'a'.repeat(64) } },
      snapshot: { ...BUNDLED, words }, audioMap: {},
    });
    assert.equal((await post('generate', { type: 'quiz', count: 10 })).json().length, 4);
  } finally {
    await app.close();
    await db.close();
  }
});

test('/v1/pitch/reference trả đường cao độ thật của từng thanh, nhận mã thanh hoặc một tiếng', async () => {
  const app = await makeApp({ AUTH_REQUIRED: 'false' });
  const get = (id) => app.inject({ method: 'GET', url: `/v1/pitch/reference/${encodeURIComponent(id)}` });
  try {
    for (const tone of PitchReferenceFlyweight.all()) {
      for (const id of [tone.id, tone.syllable, tone.syllable.normalize('NFD')]) {
        const res = await get(id);
        assert.equal(res.statusCode, 200, res.body);
        assert.equal(res.json().tone, tone.id, id);
        assert.deepEqual(res.json().contourSemitones, [...tone.contour]);
      }
    }
    assert.equal((await get('hai tiếng')).statusCode, 400);
  } finally {
    await app.close();
  }
});
