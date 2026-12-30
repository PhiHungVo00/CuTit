import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUNDLED, getContentSource } from '@vietlearning/content';
import { schema } from '../dist/db/client.js';
import { bearer, enrollFully, grant, makeAdminApp } from './admin-helpers.mjs';

test('độ phủ hợp nhất hai nguồn và hàng chờ giữ quyền, cấm tự duyệt, ghi audit', async (t) => {
  const ctx = await makeAdminApp();
  t.after(() => ctx.close());
  const db = await ctx.db();
  const prefix = '/admin/v1/content';
  const get = (headers, path) => ctx.app.inject({ url: prefix + path, headers });
  const decide = (headers, id, decision, payload) => ctx.app.inject({
    method: 'POST', url: `${prefix}/audio/${id}/${decision}`, headers, payload,
  });
  async function staff(name, role) {
    const { userId } = await grant(ctx, name, role);
    return { userId, headers: bearer((await enrollFully(ctx, name)).accessToken) };
  }
  const editor = await staff('audio.editor', 'editor');
  const author = await staff('audio.author', 'reviewer');
  const reviewer = await staff('audio.reviewer', 'reviewer');
  const support = await staff('audio.support', 'support');
  assert.equal((await get(undefined, '/audio-coverage')).statusCode, 401);
  assert.equal((await get(support.headers, '/audio-coverage')).statusCode, 403);
  assert.equal((await get(support.headers, '/audio-review')).statusCode, 403);
  assert.equal((await get(editor.headers, '/audio-review?offset=-1')).statusCode, 400);
  const bundled = await get(editor.headers, '/audio-coverage');
  assert.equal(bundled.statusCode, 200, bundled.body);
  assert.equal(bundled.json().units.length, BUNDLED.course.units.length);
  const intro = bundled.json().units.find(({ id }) => id === 'u0d');
  assert.equal(intro.groups.find(({ kind, dialect }) => kind === 'passage' && dialect === 'north').total, 4);

  const bundle = structuredClone(BUNDLED);
  const unit = bundle.course.units.find(({ id }) => id === 'u1');
  const story = bundle.stories.find(({ unit }) => unit === 'u1');
  const situation = bundle.situations[0];
  const dialogue = bundle.dialogues.find(({ unit }) => unit === 'u1');
  const words = bundle.words.slice(0, 3);
  const [released, approved, pending] = ['Cá vàng', 'Cá bạc', 'Cá xanh'];
  for (const [index, text] of [released, approved, pending].entries()) words[index].vi = text;
  story.lines = story.lines.slice(0, 2);
  story.lines[0].text = 'Bé đi học.';
  story.lines[1].text = 'Bé đi về.';
  unit.lessons = [
    { ...unit.lessons[0], exercises: [
      ...words.map(({ id }) => ({ type: 'listen', word: id })),
      { type: 'listen', word: words[0].id },
      { type: 'story', story: story.id }, { type: 'situation', situation: situation.id },
    ] },
    { id: 'u1l-rp', title: 'Nhập vai', titleEn: 'Roleplay', roleplay: dialogue.aiScenarioId, exercises: [] },
    { id: 'u1l-off', title: 'Bài ngừng', titleEn: 'Inactive lesson', inactive: true, exercises: [{ type: 'listen', word: bundle.words[3].id }] },
  ];
  const unlinkedDialogue = {
    ...dialogue,
    id: 'd-u1-other',
    aiScenarioId: 'sc-unlinked',
    nodes: [{ id: 'n1', cutit: 'Câu hội thoại không gắn bài nào.', cutitEn: 'Unlinked line.', options: [] }],
  };
  bundle.dialogues.push(unlinkedDialogue);
  const inactiveUnit = { ...bundle.course.units.find(({ id }) => id === 'u2'), inactive: true };
  const allInactiveUnit = bundle.course.units.find(({ id }) => id === 'u3');
  allInactiveUnit.lessons = allInactiveUnit.lessons.map((lesson) => ({ ...lesson, inactive: true }));
  unit.testOut = [];
  bundle.course.units = [unit, inactiveUnit, allInactiveUnit];
  const key = 'a'.repeat(64);
  await db.insert(schema.contentReleases).values([
    { version: 1, snapshot: BUNDLED, manifest: {}, audioMap: { 'u1-north': { [pending]: key } } },
    { version: 2, snapshot: bundle, manifest: {}, audioMap: {
      'u1-north': { [released.normalize('NFD')]: key, [story.lines[0].text]: key, [dialogue.nodes[0].cutit]: key },
      'chung-north': { [situation.scene]: key },
    } },
  ]);
  const row = (text, status = 'in_review', dialect = 'north') => ({
    text, status, dialect, origin: 'record', blobKey: `content/audio/${key}.wav`, sha256: key, editedBy: author.userId,
  });
  const [candidate, returned] = await db.insert(schema.contentAudio).values([
    row(pending), row('Đọc lại câu này.'), row(approved, 'approved'), row(story.lines[0].text, 'approved'), row(pending, 'rejected'),
  ]).returning();

  const sourceBefore = getContentSource();
  const coverage = await get(editor.headers, '/audio-coverage');
  assert.equal(coverage.statusCode, 200, coverage.body);
  assert.equal(getContentSource(), sourceBefore);
  const [result] = coverage.json().units;
  assert.equal(coverage.json().units.length, 1);
  const group = (kind, dialect = 'north') => result.groups.find((g) => g.kind === kind && g.dialect === dialect);
  assert.deepEqual(group('word'), { kind: 'word', dialect: 'north', total: 3, covered: 2, missing: [pending] });
  assert.equal(group('word', 'central').covered, 0);
  assert.equal(group('word', 'south').covered, 0);
  assert.equal(group('storyLine').covered, 1);
  assert.deepEqual(group('storyLine').missing, [story.lines[1].text]);
  assert.equal(group('situation').covered, 1);
  assert.deepEqual(group('dialogue'), {
    kind: 'dialogue', dialect: 'north', total: group('dialogue').total, covered: 1,
    missing: group('dialogue').missing,
  });
  assert.equal(group('dialogue').missing.includes('Câu hội thoại không gắn bài nào.'), false);
  assert.equal(group('word').missing.includes(bundle.words[3].vi), false);

  const queueFor = async ({ headers }, suffix = '') => {
    const res = await get(headers, '/audio-review' + suffix);
    assert.equal(res.statusCode, 200, res.body);
    return res.json();
  };
  assert.deepEqual((await queueFor(reviewer)).items.map(({ id }) => id).sort(), [candidate.id, returned.id].sort());
  assert.ok((await queueFor(reviewer)).items.every(({ canReview }) => canReview));
  assert.ok((await queueFor(author)).items.every(({ canReview }) => !canReview));
  assert.ok((await queueFor(editor)).items.every(({ canReview }) => !canReview));
  assert.equal((await decide(editor.headers, candidate.id, 'approve')).statusCode, 403);
  assert.equal((await decide(author.headers, candidate.id, 'approve')).json().error, 'self_review');
  assert.equal((await decide(author.headers, returned.id, 'reject', { reason: 'Thử tự từ chối' })).json().error, 'self_review');
  // Chủ app tự duyệt được bản chính mình tải lên.
  const owner = await staff('audio.owner', 'owner');
  const [mine] = await db.insert(schema.contentAudio).values({ ...row('Bản của chủ app.'), editedBy: owner.userId }).returning();
  assert.equal((await queueFor(owner)).items.find(({ id }) => id === mine.id).canReview, true);
  assert.equal((await decide(owner.headers, mine.id, 'approve')).statusCode, 200);
  assert.equal((await decide(reviewer.headers, candidate.id, 'approve')).statusCode, 200);
  assert.equal((await decide(reviewer.headers, returned.id, 'reject', { reason: 'Cần đọc lại' })).statusCode, 200);
  assert.deepEqual(await queueFor(reviewer), { items: [], nextOffset: null });
  const logs = (await db.select().from(schema.adminAuditLog)).filter(({ action }) => action.startsWith('content.audio_'));
  assert.deepEqual(logs.map(({ action }) => action).sort(), ['content.audio_approve', 'content.audio_approve', 'content.audio_reject']);

  await db.insert(schema.contentAudio).values(Array.from({ length: 21 }, (_, index) => ({
    ...row(`Bản chờ ${index}`), createdAt: new Date(ctx.state.now + index),
  })));
  const first = await queueFor(reviewer);
  assert.equal(first.items.length, 20);
  assert.equal(first.nextOffset, 20);
  const next = await queueFor(reviewer, `?offset=${first.nextOffset}`);
  assert.deepEqual(next.items.map(({ text }) => text), ['Bản chờ 20']);
  assert.equal(next.nextOffset, null);
});
