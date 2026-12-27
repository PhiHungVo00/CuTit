import test from 'node:test';
import assert from 'node:assert/strict';
import { BUNDLED } from '@vietlearning/content';
import { schema } from '../dist/db/client.js';
import { makeApp, testDbProvider } from './helpers.mjs';

const { contentReleases } = schema;

test('/v1/sentence/check đọc bản phát hành mới nhất và tôn trọng showInBuilder', async () => {
  const db = testDbProvider();
  const app = await makeApp({ AUTH_REQUIRED: 'false' }, { db });
  const post = (payload) => app.inject({ method: 'POST', url: '/v1/sentence/check', payload });

  try {
    // Chưa có bản phát hành: giữ nguyên mặc định kho cũ s* hiện, cs* ẩn
    assert.equal((await post({ itemId: 's13', tokens: ['Cô ấy', 'mặc', 'áo', 'đỏ'] })).statusCode, 200);
    assert.equal((await post({ itemId: 'cs1', tokens: ['Chào', 'chị', 'ạ'] })).statusCode, 404);

    const d = await db.get();
    const csShown = {
      id: 'cs99',
      level: 1,
      topic: 'Mua sắm',
      tokens: [
        { text: 'Cô ấy', tag: 'S' },
        { text: 'mặc', tag: 'V' },
        { text: 'áo', tag: 'N' },
        { text: 'đỏ', tag: 'MOD' },
      ],
      accepted: [[0, 1, 2, 3]],
      translation: 'She wears a red shirt.',
      reviewed: true,
      showInBuilder: true,
    };
    const csHidden = { ...csShown, id: 'cs98', showInBuilder: undefined };
    const sHidden = { ...BUNDLED.sentences.find((s) => s.id === 's13'), showInBuilder: false };
    const sLegacy = BUNDLED.sentences.find((s) => s.id === 's1');

    await d.insert(contentReleases).values({
      version: 1,
      publishedAt: new Date('2026-12-27T00:00:00Z'),
      publishedBy: null,
      rolledBackFrom: null,
      manifest: {
        version: 1,
        publishedAt: '2026-12-27T00:00:00.000Z',
        units: {},
        shared: { hash: 'a'.repeat(64) },
      },
      snapshot: {
        ...BUNDLED,
        sentences: [sLegacy, sHidden, csHidden, csShown],
      },
      audioMap: {},
    });

    const ok = await post({ itemId: 'cs99', tokens: ['Cô ấy', 'mặc', 'áo', 'đỏ'] });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().valid, true);

    const bad = await post({ itemId: 'cs99', tokens: ['Cô ấy', 'mặc', 'đỏ', 'áo'] });
    assert.equal(bad.statusCode, 200);
    assert.equal(bad.json().valid, false);
    assert.ok(bad.json().errors[0].includes('SAU danh từ'));

    assert.equal((await post({ itemId: 'cs98', tokens: ['Cô ấy', 'mặc', 'áo', 'đỏ'] })).statusCode, 404);
    assert.equal((await post({ itemId: 's13', tokens: ['Cô ấy', 'mặc', 'áo', 'đỏ'] })).statusCode, 404);
    assert.equal((await post({ itemId: 's1', tokens: ['Tôi', 'ăn', 'phở'] })).statusCode, 200);
  } finally {
    await app.close();
    await db.close();
  }
});
