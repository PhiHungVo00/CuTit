import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { BUNDLED, BUNDLED_PITCH_REFERENCES, CULTURE_CARDS, DIALECT_DICTIONARY, HONORIFIC_PAIRS_20, PitchReferenceFlyweight, ROLEPLAY_SCENARIOS, TONE_SETS, getToneSets, setContentSource } from '@vietlearning/content';
import { PLACEMENT_QUESTIONS } from '@vietlearning/content/placement-server';
import { APP_PAGES } from '@vietlearning/content/pages';
import { schema } from '../dist/db/client.js';
import { mockTutorTurn } from '../dist/services/chat/mockTutor.js';
import { readPublishedLearnerContent } from '../dist/services/content/publishedLearnerContent.js';
import { seedFromBundled, seedLearnerContent } from '../dist/services/content/seed.js';
import { PublishedCultureCardsSchema } from '@vietlearning/contracts/course';
import { bearer, enrollFully, grant, makeAdminApp } from './admin-helpers.mjs';
import { guest } from './helpers.mjs';

test('placement releases stay private and active sessions keep their bank; tone sets reach learners', async () => {
  const blobDir = mkdtempSync(join(tmpdir(), 'placement-tone-release-'));
  const ctx = await makeAdminApp({ BLOB_DIR: blobDir });
  try {
    const db = await ctx.db();
    await seedLearnerContent(db);
    await seedFromBundled(db);
    await grant(ctx, 'bien.tap', 'editor');
    await grant(ctx, 'duyet.1', 'reviewer');
    const editor = bearer((await enrollFully(ctx, 'bien.tap')).accessToken);
    const reviewer = bearer((await enrollFully(ctx, 'duyet.1')).accessToken);
    const learner = (await guest(ctx.app)).headers;
    const http = (headers, method, url, payload) => ctx.app.inject({ headers, method, url, payload });
    const admin = (headers, method, path, payload) => http(headers, method, `/admin/v1/content${path}`, payload);
    const ok = async (pending) => {
      const reply = await pending;
      assert.equal(reply.statusCode, 200, reply.body);
      return reply.json();
    };
    const hashOf = async (headers, id) => (await ok(admin(headers, 'GET', `/items/${id}`))).current.hash;
    const approve = async (id) => {
      const submitHash = await hashOf(editor, id);
      await ok(admin(editor, 'POST', `/items/${id}/submit`, { baseHash: submitHash }));
      assert.equal((await admin(editor, 'POST', `/items/${id}/approve`, { baseHash: submitHash })).statusCode, 403);
      const reviewHash = await hashOf(reviewer, id);
      assert.equal((await ok(admin(reviewer, 'POST', `/items/${id}/approve`, { baseHash: reviewHash }))).current.doc.reviewed, true);
    };
    const release = () => admin(reviewer, 'POST', '/release');
    const step = (payload) => ok(http(learner, 'POST', '/v1/placement/next', payload));
    const marker = 'private-placement-release-marker';
    const docs = PLACEMENT_QUESTIONS.filter((q) => q.level === 2).map((q) => ({
      ...q, prompt: `${marker} ${q.id}`, answer: 1,
    }));
    for (const doc of docs) {
      await ok(admin(editor, 'PUT', `/items/${doc.id}`, { baseRev: 1, baseHash: await hashOf(editor, doc.id), doc }));
      await approve(doc.id);
    }
    const tone = (await ok(admin(editor, 'POST', '/items', {
      kind: 'tone_set',
      doc: { base: 'vong', forms: { ngang: { vi: 'vong', en: 'spirit' }, huyen: { vi: 'vòng', en: 'ring' } } },
    }))).current;
    assert.match(tone.id, /^ts-\d+$/);
    await approve(tone.id);
    assert.equal(getToneSets().some(({ id }) => id === tone.id), false);
    assert.equal((await ok(release())).version, 1);
    assert.equal(getToneSets().some(({ id }) => id === tone.id), true);

    const sessionId = randomUUID();
    const { question } = await step({ sessionId });
    const pending = docs.find(({ id }) => id === question.id);
    assert.ok(pending);
    assert.equal(question.prompt, pending.prompt);
    assert.deepEqual(Object.keys(question).sort(), ['id', 'index', 'maxQuestions', 'options', 'prompt', 'promptEn']);
    assert.equal((await admin(learner, 'GET', `/items/${question.id}`)).statusCode, 401);

    await ok(admin(reviewer, 'POST', `/items/${question.id}/deprecate`, { baseHash: await hashOf(reviewer, question.id) }));
    const blocked = await release();
    assert.equal(blocked.statusCode, 422, blocked.body);
    assert.ok(blocked.json().errors.some((e) => e.reason === 'placement_pool_too_small' && e.to === '2'));
    const replacement = (await ok(admin(editor, 'POST', '/items', {
      kind: 'placement_question', doc: { ...pending, prompt: `${marker} replacement` },
    }))).current;
    assert.match(replacement.id, /^pq-\d+$/);
    await approve(replacement.id);
    assert.equal((await ok(release())).version, 2);

    assert.deepEqual((await step({ sessionId })).question, question);
    const next = await step({ sessionId, answer: {
      questionId: question.id, choice: question.options.indexOf(pending.options[pending.answer]),
    } });
    assert.equal(next.lastCorrect, true);
    const [session] = await db.select().from(schema.placementSessions).where(eq(schema.placementSessions.id, sessionId));
    assert.equal(session.stateJson.bankVersion, 1);
    const fresh = await step({ sessionId: randomUUID() });
    assert.notEqual(fresh.question.id, question.id);

    const manifest = await ok(http({}, 'GET', '/v1/content/manifest'));
    const packs = [manifest.shared, ...Object.values(manifest.units)];
    assert.ok(!JSON.stringify(manifest).includes(marker));
    for (const { hash } of packs) {
      const pack = await ok(http({}, 'GET', `/v1/content/packs/${hash}.json`));
      assert.doesNotMatch(JSON.stringify(pack), /placementQuestions|deprecatedPlacementIds|private-placement-release-marker/);
      if (hash === manifest.shared.hash) assert.deepEqual(pack.toneSets, [{ ...tone.doc, reviewed: true }]);
    }
    const exportBundle = await ok(admin(editor, 'GET', '/export?unit=all&state=approved'));
    assert.doesNotMatch(JSON.stringify(exportBundle), /placementQuestions|toneSets|private-placement-release-marker/);
    const audit = await db.select().from(schema.adminAuditLog);
    for (const id of [replacement.id, tone.id]) {
      assert.deepEqual(audit.filter((row) => row.targetId === id).map((row) => row.action).sort(),
        ['content.approve', 'content.create', 'content.submit']);
    }
    assert.ok(audit.some((row) => row.targetId === pending.id && row.action === 'content.deprecate'));
  } finally {
    setContentSource(BUNDLED);
    await ctx.app.close();
    rmSync(blobDir, { recursive: true, force: true });
  }
});

test('chỉ đưa nội dung người học đã duyệt vào gói release, giữ bản gốc trước khi phát hành', async () => {
  const blobDir = mkdtempSync(join(tmpdir(), 'learner-content-'));
  const requests = [];
  const llm = {
    name: 'fake',
    async generateJson(req) {
      requests.push(req);
      const json = 'sources' in req.schema.properties
        ? { answer: req.turns[0].parts[0].text, sources: ['c3'] }
        : { reply: 'Xin chào!', correction: null, blocks: [], completedTasks: [0, 1], newWords: [] };
      return { json, tokens: 10 };
    },
  };
  const ctx = await makeAdminApp({ BLOB_DIR: blobDir }, { llm });
  try {
    const d = await ctx.db();
    assert.equal(await seedLearnerContent(d), [ROLEPLAY_SCENARIOS, CULTURE_CARDS, HONORIFIC_PAIRS_20, DIALECT_DICTIONARY, APP_PAGES, PLACEMENT_QUESTIONS, TONE_SETS, BUNDLED_PITCH_REFERENCES]
      .reduce((count, list) => count + list.length, 0));
    assert.equal((await seedFromBundled(d)).skipped, false);
    assert.equal(await seedLearnerContent(d), 0);

    const staff = async (name, role) => {
      await grant(ctx, name, role);
      return bearer((await enrollFully(ctx, name)).accessToken);
    };
    const editor = await staff('bien.tap', 'editor');
    const reviewer = await staff('duyet.1', 'reviewer');
    const support = await staff('ho.tro', 'support');
    const owner = await staff('chu.app', 'owner'); // trang app chỉ chủ app sửa, duyệt, phát hành
    const learner = (await guest(ctx.app)).headers;
    const inject = (headers, method, url, payload) => ctx.app.inject({ method, url, headers, payload });
    const admin = (headers, method, path, payload) => inject(headers, method, `/admin/v1/content${path}`, payload);
    const ok = async (pending) => {
      const reply = await pending;
      assert.equal(reply.statusCode, 200, reply.body);
      return reply.json();
    };
    const hashOf = async (headers, id) => (await ok(admin(headers, 'GET', `/items/${id}`))).current.hash;
    const chat = (scenarioId) => inject({ ...learner, accept: 'text/event-stream' }, 'POST', '/v1/chat/turn', {
      scenarioId, userText: 'Xin chào', sessionId: '7d444840-9dc0-11d1-b245-5ffdce74fad2',
    });
    const ask = (question = 'Có được cắm đũa vào bát cơm không?') =>
      inject(learner, 'POST', '/v1/culture/ask', { question });
    const shared = async () => {
      const { shared: { hash } } = await ok(inject({}, 'GET', '/v1/content/manifest'));
      return ok(inject({}, 'GET', `/v1/content/packs/${hash}.json`));
    };
    const scenario = ROLEPLAY_SCENARIOS[0];
    const card = CULTURE_CARDS.find((item) => item.id === 'c3');
    const scenarioDoc = { ...scenario, title: 'Nhập vai thử nghiệm', tasks: ['Hỏi thăm'], tasksEn: ['Ask how someone is'] };
    const cardDoc = { ...card, content: 'Đũa thử nghiệm: đặt ngang cạnh bát.' };
    const pairDoc = { ...HONORIFIC_PAIRS_20[0], example: 'Ví dụ thử nghiệm.' };
    const dialectDoc = { ...DIALECT_DICTIONARY[0], meaning: 'Nghĩa thử nghiệm.' };
    const pageDocs = APP_PAGES.map(({ id, vi, en }) => ({
      id,
      vi: { [Object.keys(vi)[0]]: 'Tiêu đề thử nghiệm' },
      en: { [Object.keys(en)[0]]: 'Test heading' },
    }));
    const editedDocs = [scenarioDoc, cardDoc, pairDoc, dialectDoc, ...pageDocs];
    const release = () => admin(reviewer, 'POST', '/release');

    assert.equal((await admin(learner, 'GET', '/items?kind=roleplay_scenario')).statusCode, 401);
    assert.equal((await admin(support, 'GET', '/items?kind=culture_card')).statusCode, 403);
    assert.equal((await admin(editor, 'POST', '/release')).statusCode, 403);
    assert.equal((await ok(admin(editor, 'GET', '/items?kind=culture_card'))).total, CULTURE_CARDS.length);
    assert.ok((await ok(admin(editor, 'GET', '/items'))).total > CULTURE_CARDS.length);
    const scenarioHash = await hashOf(editor, scenario.id);
    assert.equal((await admin(editor, 'PUT', `/items/${scenario.id}`, { baseRev: 1, baseHash: scenarioHash, doc: { ...scenarioDoc, tasksEn: ['One', 'Two'] } })).statusCode, 422);
    assert.equal((await ok(admin(editor, 'GET', '/items?kind=app_page'))).total, APP_PAGES.length);
    const terms = pageDocs[0];
    const termsHash = await hashOf(owner, terms.id);
    for (const vi of [{ termsTitle: '   ' }, { unknownKey: 'Không có trên trang' }]) {
      assert.equal((await admin(owner, 'PUT', `/items/${terms.id}`, { baseRev: 1, baseHash: termsHash, doc: { ...terms, vi } })).statusCode, 422);
    }

    const baseChat = await chat(scenario.id);
    assert.equal(baseChat.statusCode, 200, baseChat.body);
    assert.ok(requests.at(-1).system.includes(scenario.title));
    assert.ok((await ok(ask())).answer.includes(card.content));

    for (const doc of editedDocs) {
      const path = `/items/${doc.id}`;
      const isPage = doc.id.startsWith('page-');
      const baseHash = await hashOf(isPage ? owner : editor, doc.id);
      if (isPage) assert.equal((await admin(editor, 'PUT', path, { baseRev: 1, baseHash, doc })).statusCode, 403);
      const edited = await ok(admin(isPage ? owner : editor, 'PUT', path, { baseRev: 1, baseHash, doc }));
      assert.equal(edited.current.status, 'draft');
      assert.equal(edited.current.doc.reviewed, false);
      assert.equal((await admin(reviewer, 'POST', `${path}/approve`, { baseHash: edited.current.hash })).statusCode, 409);
    }
    const newScenario = (await ok(admin(editor, 'POST', '/items', { kind: 'roleplay_scenario', doc: scenarioDoc }))).current.id;
    const newCard = (await ok(admin(editor, 'POST', '/items', { kind: 'culture_card', doc: { ...cardDoc, title: 'Zzxzzq' } }))).current.id;
    assert.match(newScenario, /^sc-\d+$/);
    assert.match(newCard, /^cc-\d+$/);
    for (const [kind, doc, prefix] of [['honorific_pair', pairDoc, /^hp-\d+$/], ['dialect_entry', dialectDoc, /^de-\d+$/]]) {
      const item = (await ok(admin(editor, 'POST', '/items', { kind, doc }))).current;
      assert.match(item.id, prefix);
      assert.equal(item.status, 'draft');
    }
    assert.equal((await chat(newScenario)).statusCode, 404);
    assert.deepEqual((await ok(ask('Zzxzzq'))).sources, []);
    assert.equal((await ok(release())).version, 1);
    const fields = ['roleplayScenarios', 'cultureCards', 'honorificPairs', 'dialectEntries', 'appPages', 'extraAppPages'];
    const basePack = await shared();
    for (const field of fields) assert.equal(basePack[field], undefined);

    for (const { id } of editedDocs) {
      const path = `/items/${id}`;
      const submitHash = await hashOf(editor, id);
      assert.equal((await ok(admin(editor, 'POST', `${path}/submit`, { baseHash: submitHash }))).current.status, 'in_review');
      assert.equal((await admin(editor, 'POST', `${path}/approve`, { baseHash: submitHash })).statusCode, 403);
      const reviewHash = await hashOf(reviewer, id);
      assert.equal((await ok(admin(reviewer, 'POST', `${path}/approve`, { baseHash: reviewHash }))).current.doc.reviewed, true);
    }
    assert.equal((await seedLearnerContent(d)), 0);
    assert.equal((await chat(scenario.id)).statusCode, 200);
    assert.ok(requests.at(-1).system.includes(scenario.title));
    assert.ok((await ok(ask())).answer.includes(card.content));
    const approvedPack = await shared();
    for (const field of fields) assert.equal(approvedPack[field], undefined);

    assert.equal((await release()).statusCode, 403);
    assert.equal((await ok(admin(owner, 'POST', '/release'))).version, 2);
    const pack = await shared();
    assert.deepEqual(pack.roleplayScenarios.map(({ id }) => id), [scenario.id]);
    assert.deepEqual(pack.cultureCards.map(({ id }) => id), [card.id]);
    assert.deepEqual(pack.honorificPairs, [{ ...pairDoc, reviewed: true }]);
    assert.deepEqual(pack.dialectEntries, [{ ...dialectDoc, reviewed: true }]);
    const legacyIds = new Set(['page-terms', 'page-privacy', 'page-guide', 'page-help']);
    const expectedPages = (keep) => pageDocs
      .filter(({ id }) => keep(id))
      .map((doc) => ({ ...doc, reviewed: true }))
      .sort((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(pack.appPages.map(({ baseHash, ...doc }) => doc), expectedPages((id) => legacyIds.has(id)));
    assert.deepEqual(pack.extraAppPages.map(({ baseHash, ...doc }) => doc), expectedPages((id) => !legacyIds.has(id)));
    const updatedChat = await chat(scenario.id);
    assert.equal(updatedChat.statusCode, 200, updatedChat.body);
    assert.ok(requests.at(-1).system.includes(scenarioDoc.title));
    assert.ok(requests.at(-1).system.includes(scenarioDoc.tasks[0]));
    assert.match(updatedChat.body, /"completedTasks":\[0\]/);
    assert.ok((await ok(ask())).answer.includes(cardDoc.content));
    assert.equal((await chat(newScenario)).statusCode, 404);
    assert.deepEqual((await ok(ask('Zzxzzq'))).sources, []);

    const audit = await d.select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.action, 'content.approve'));
    assert.deepEqual(audit.map((row) => row.targetType).sort(), [
      ...pageDocs.map(() => 'app_page'), 'culture_card', 'dialect_entry', 'honorific_pair', 'roleplay_scenario',
    ]);
    for (const id of [newScenario, newCard]) {
      await ok(admin(editor, 'POST', `/items/${id}/submit`, { baseHash: await hashOf(editor, id) }));
      await ok(admin(reviewer, 'POST', `/items/${id}/approve`, { baseHash: await hashOf(reviewer, id) }));
    }
    assert.equal((await ok(release())).version, 3);
    assert.equal((await chat(newScenario)).statusCode, 200);
    assert.ok((await ok(ask('Zzxzzq'))).sources.includes(newCard));

    const [row] = await d.select().from(schema.contentReleases).where(eq(schema.contentReleases.version, 3));
    await d.update(schema.contentReleases).set({
      snapshot: { ...row.snapshot, roleplayScenarios: [{ id: scenario.id }], cultureCards: [{ ...cardDoc, reviewed: false }] },
    }).where(eq(schema.contentReleases.version, 3));
    assert.equal((await chat(scenario.id)).statusCode, 200);
    assert.ok(requests.at(-1).system.includes(scenario.title));
    assert.ok((await ok(ask())).answer.includes(card.content));
  } finally {
    await ctx.close();
    setContentSource(BUNDLED);
    rmSync(blobDir, { recursive: true, force: true });
  }
});

test('bộ giả lập gợi ý nhiệm vụ đã sửa và không chấm theo từ khóa của bản gốc', () => {
  const scenario = { ...ROLEPLAY_SCENARIOS[0], tasks: ['Nhờ mở cửa'], tasksEn: ['Ask someone to open the door'] };
  const result = mockTutorTurn({ scenario, userText: 'Mua hai cân', history: [], correctionLevel: 'off' });
  assert.ok(result.reply.includes(scenario.tasks[0]));
  assert.deepEqual(result.completedTasks, []);
});

test('lỗi đọc bản phát hành giao lại cho route dùng bản gốc', async () => {
  const db = { async get() { throw new Error('DB unavailable'); } };
  let warned = false;
  const log = { warn() { warned = true; } };
  assert.equal(await readPublishedLearnerContent(db, 'cultureCards', PublishedCultureCardsSchema, log), undefined);
  assert.equal(warned, true);
});

test('pitch_reference: soạn/duyệt/phát hành đường cao độ mẫu, kiểm hợp lệ và fallback về bản đóng gói', async () => {
  const blobDir = mkdtempSync(join(tmpdir(), 'pitch-ref-release-'));
  const ctx = await makeAdminApp({ BLOB_DIR: blobDir });
  try {
    const db = await ctx.db();
    await seedLearnerContent(db);
    await seedFromBundled(db);
    await grant(ctx, 'bien.tap', 'editor');
    await grant(ctx, 'duyet.1', 'reviewer');
    const editor = bearer((await enrollFully(ctx, 'bien.tap')).accessToken);
    const reviewer = bearer((await enrollFully(ctx, 'duyet.1')).accessToken);
    const learner = (await guest(ctx.app)).headers;
    const http = (headers, method, url, payload) => ctx.app.inject({ headers, method, url, payload });
    const admin = (headers, method, path, payload) => http(headers, method, `/admin/v1/content${path}`, payload);
    const ok = async (pending) => {
      const reply = await pending;
      assert.equal(reply.statusCode, 200, reply.body);
      return reply.json();
    };
    const hashOf = async (headers, id) => (await ok(admin(headers, 'GET', `/items/${id}`))).current.hash;

    const bundledNgang = BUNDLED_PITCH_REFERENCES.find((t) => t.id === 'ngang');
    assert.deepEqual([...PitchReferenceFlyweight.get('ngang').contour], [...bundledNgang.contour]);
    assert.equal((await admin(editor, 'POST', '/items', { kind: 'pitch_reference', doc: { ...bundledNgang } })).statusCode, 409);

    const baseHash = await hashOf(editor, 'ngang');
    const { id: _id, reviewed: _rev, ...editable } = bundledNgang;
    void _id; void _rev;
    // Kiểm hợp lệ số điểm và khoảng giá trị
    assert.equal((await admin(editor, 'PUT', '/items/ngang', { baseRev: 1, baseHash, doc: { ...editable, contour: [0, 0, 0] } })).statusCode, 422);
    assert.equal((await admin(editor, 'PUT', '/items/ngang', { baseRev: 1, baseHash, doc: { ...editable, contour: Array(41).fill(0) } })).statusCode, 422);
    assert.equal((await admin(editor, 'PUT', '/items/ngang', { baseRev: 1, baseHash, doc: { ...editable, contour: [0, 0, 0, 0, 0, 30] } })).statusCode, 422);
    assert.equal((await admin(editor, 'PUT', '/items/ngang', { baseRev: 1, baseHash, doc: { ...editable, contour: [0, 0, 0, 0, 0, -25] } })).statusCode, 422);

    const newContour = [0.5, 0.4, 0.3, 0.2, 0.1, 0, -0.1, -0.2];
    const edited = await ok(admin(editor, 'PUT', '/items/ngang', { baseRev: 1, baseHash, doc: { ...editable, contour: newContour } }));
    assert.equal(edited.current.status, 'draft');
    await ok(admin(editor, 'POST', '/items/ngang/submit', { baseHash: edited.current.hash }));
    const reviewHash = await hashOf(reviewer, 'ngang');
    await ok(admin(reviewer, 'POST', '/items/ngang/approve', { baseHash: reviewHash }));
    // Không cho ngừng dùng một trong 6 thanh điệu cố định
    assert.equal((await admin(reviewer, 'POST', '/items/ngang/deprecate', { baseHash: await hashOf(reviewer, 'ngang') })).statusCode, 409);
    // Chưa phát hành => vẫn trả bản đóng gói
    assert.deepEqual([...PitchReferenceFlyweight.get('ngang').contour], [...bundledNgang.contour]);
    assert.equal((await ok(admin(reviewer, 'POST', '/release'))).version, 1);
    assert.deepEqual([...PitchReferenceFlyweight.get('ngang').contour], newContour);
    const apiPitch = await ok(http(learner, 'GET', '/v1/pitch/reference/ngang'));
    assert.deepEqual(apiPitch.contourSemitones, newContour);
    // Đưa về nguồn đóng gói => fallback đúng
    setContentSource(BUNDLED);
    assert.deepEqual([...PitchReferenceFlyweight.get('ngang').contour], [...bundledNgang.contour]);
  } finally {
    setContentSource(BUNDLED);
    await ctx.close();
    rmSync(blobDir, { recursive: true, force: true });
  }
});
