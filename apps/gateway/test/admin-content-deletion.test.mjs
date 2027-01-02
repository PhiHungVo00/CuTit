import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { CUSTOM_TRACE_MIN_APP_BUILD } from '@vietlearning/contracts/course';
import { BUNDLED, setContentSource } from '@vietlearning/content';
import { schema } from '../dist/db/client.js';
import { seedFromBundled } from '../dist/services/content/seed.js';
import { bearer, enrollFully, grant, makeAdminApp } from './admin-helpers.mjs';

test('xóa bài và mục chưa phát hành, chặn tham chiếu và giữ lịch sử qua các bản phát hành', async (t) => {
  const blobDir = await mkdtemp(join(tmpdir(), 'admin-delete-content-'));
  t.after(() => rm(blobDir, { recursive: true, force: true }));
  const ctx = await makeAdminApp({ BLOB_DIR: blobDir });
  try {
    const db = await ctx.db();
    await seedFromBundled(db);
    await grant(ctx, 'chu.xoa.thu', 'owner');
    await grant(ctx, 'soan.xoa.thu', 'editor');
    const owner = bearer((await enrollFully(ctx, 'chu.xoa.thu')).accessToken);
    const editor = bearer((await enrollFully(ctx, 'soan.xoa.thu')).accessToken);
    const call = (method, path, payload, headers = owner) => ctx.app.inject({ method, url: `/admin/v1/content${path}`, payload, headers });
    const ok = async (operation) => {
      const response = await operation;
      assert.equal(response.statusCode, 200, response.body);
      return response.json();
    };
    const unit = BUNDLED.course.units[0];
    const path = `/items/${unit.id}`;
    const original = (await ok(call('GET', path))).current;
    const word = (await ok(call('POST', '/items', { kind: 'word', doc: { vi: 'ví dụ', en: 'example' } }))).current;
    const wordPath = `/items/${word.id}`;
    const removeWord = () => call('DELETE', wordPath, { baseHash: word.hash });
    assert.equal((await call('DELETE', wordPath, { baseHash: word.hash }, editor)).statusCode, 403);
    const lesson = { id: `${unit.id}-qa-delete`, title: 'Bài thử xóa', titleEn: 'Deletion test', exercises: [{ type: 'listen', word: word.id }] };
    const save = (previous, doc) => ok(call('PUT', path, { doc, baseHash: previous.hash, baseRev: previous.rev }));
    const edited = (await save(original, { ...unit, lessons: [...unit.lessons, lesson] })).current;
    assert.deepEqual((await removeWord()).json(), { error: 'in_use', refs: [{ from: unit.id, to: word.id }] });
    assert.equal((await call('PUT', path, { doc: unit, baseHash: edited.hash, baseRev: edited.rev })).statusCode, 409);
    assert.ok((await ok(call('GET', `${path}/deletion`))).lessons.includes(lesson.id));
    const lessonPath = `${path}/lessons/${lesson.id}`;
    assert.equal((await call('DELETE', lessonPath, { baseHash: original.hash })).json().error, 'stale');
    assert.equal((await call('DELETE', lessonPath, { baseHash: edited.hash }, editor)).statusCode, 403);
    await ok(call('DELETE', lessonPath, { baseHash: edited.hash }));
    await ok(removeWord());
    assert.equal((await call('GET', wordPath)).statusCode, 404);
    const afterDeletion = await ok(call('GET', path));
    assert.ok(afterDeletion.revisions.every(({ doc }) => !doc.lessons.some(({ id }) => id === lesson.id)));
    assert.deepEqual(afterDeletion.current.doc.lessons, unit.lessons);
    assert.equal((await call('DELETE', `${path}/lessons/${unit.lessons[0].id}`, { baseHash: afterDeletion.current.hash })).statusCode, 409);

    const custom = { ...lesson, id: `${lesson.id}-race`, exercises: unit.lessons[0].exercises };
    const saved = (await save(afterDeletion.current, { ...unit, lessons: [...unit.lessons, custom] })).current;
    const submitted = (await ok(call('POST', `${path}/submit`, { baseHash: saved.hash }))).current;
    const approved = (await ok(call('POST', `${path}/approve`, { baseHash: submitted.hash }))).current;
    const [release, deletion] = await Promise.all([call('POST', '/release'), call('DELETE', `${path}/lessons/${custom.id}`, { baseHash: approved.hash })]);
    assert.equal(release.statusCode, 200, release.body);
    const [published] = await db.select().from(schema.contentReleases);
    const released = Object.hasOwn(published.manifest.units[unit.id].lessons, custom.id);
    assert.equal(deletion.statusCode, released ? 409 : 200, deletion.body);
    const actions = await db.select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.action, 'content.delete'));
    assert.equal(actions.filter(({ meta }) => meta.removed).length, released ? 2 : 3);
    const lessonAudit = actions.find(({ meta }) => meta.lessonId === lesson.id);
    assert.ok(lessonAudit);
    assert.equal(lessonAudit.meta.label, lesson.title);
    assert.deepEqual(lessonAudit.meta.doc, lesson);
    const wordAudit = actions.find(({ targetId, meta }) => targetId === word.id && meta.removed);
    assert.ok(wordAudit);
    assert.equal(wordAudit.meta.label, 'ví dụ');
    assert.deepEqual(wordAudit.meta.doc, word.doc);

    // Bản rejected đã bị bản mới thay không được chặn xóa mục chưa phát hành.
    const orphanWord = (await ok(call('POST', '/items', { kind: 'word', doc: { vi: 'từ nháp bỏ', en: 'discarded ref' } }))).current;
    const uBefore = (await ok(call('GET', path))).current;
    const withOrphan = { ...lesson, id: `${lesson.id}-rej`, exercises: [{ type: 'listen', word: orphanWord.id }] };
    const rejDraft = (await save(uBefore, { ...uBefore.doc, lessons: [...uBefore.doc.lessons, withOrphan] })).current;
    const rejSub = (await ok(call('POST', `${path}/submit`, { baseHash: rejDraft.hash }))).current;
    const rejected = (await ok(call('POST', `${path}/reject`, { baseHash: rejSub.hash, reason: 'bỏ liên kết' }))).current;
    // Khi bản rejected còn là bản mới nhất, vẫn phải chặn xóa orphanWord.
    assert.equal((await call('DELETE', `/items/${orphanWord.id}`, { baseHash: orphanWord.hash })).statusCode, 409);
    // Khi bản rejected đã bị bản nháp mới thay (không còn trỏ orphanWord), xóa được bình thường.
    const replacedLesson = { ...withOrphan, exercises: unit.lessons[0].exercises };
    await save(rejected, { ...rejected.doc, lessons: [...uBefore.doc.lessons, replacedLesson] });
    await ok(call('DELETE', `/items/${orphanWord.id}`, { baseHash: orphanWord.hash }));
    assert.equal((await call('GET', `/items/${orphanWord.id}`)).statusCode, 404);

    const guide = { width: 440, strokes: ['M 150 240 L 150 500', 'M 100 320 L 220 320'] };
    const letterDoc = { glyph: 'f', kind: 'consonant', sound: 'ép' };
    assert.equal((await call('POST', '/items', { kind: 'letter', doc: { ...letterDoc, traceGuide: { width: 440, strokes: ['M 150 240 Z'] } } })).statusCode, 422);
    const letter = (await ok(call('POST', '/items', { kind: 'letter', doc: { ...letterDoc, traceGuide: guide } }))).current;
    const approve = async (item) => {
      const itemPath = `/items/${item.id}`;
      const { current } = await ok(call('POST', `${itemPath}/submit`, { baseHash: item.hash }));
      await ok(call('POST', `${itemPath}/approve`, { baseHash: current.hash }));
    };
    await approve(letter);
    const unitWithTrace = (await ok(call('GET', path))).current;
    assert.equal((await call('PUT', path, {
      doc: { ...unitWithTrace.doc, lessons: [...unitWithTrace.doc.lessons, { ...lesson, id: `${lesson.id}-bad-trace`, exercises: [{ type: 'trace', glyph: letter.id }] }] },
      baseHash: unitWithTrace.hash, baseRev: unitWithTrace.rev,
    })).statusCode, 422);
    const traceLesson = { ...lesson, id: `${lesson.id}-trace`, exercises: [{ type: 'traceLetter', letter: letter.id }] };
    await approve((await save(unitWithTrace, { ...unitWithTrace.doc, lessons: [...unitWithTrace.doc.lessons, traceLesson] })).current);
    const traceRelease = await ok(call('POST', '/release'));
    const traceSnapshot = (await db.select().from(schema.contentReleases).where(eq(schema.contentReleases.version, traceRelease.version)))[0];
    assert.deepEqual(traceSnapshot.snapshot.letters.find(({ id }) => id === letter.id).traceGuide, guide);
    assert.equal(traceSnapshot.manifest.units[unit.id].lessons[traceLesson.id], CUSTOM_TRACE_MIN_APP_BUILD);
    const itemStatus = await ok(call('GET', `/items/${letter.id}/deletion`));
    assert.equal(itemStatus.item, false);

    // Xóa bài/mục chưa phát hành ngay sau khi từ chối: chấp nhận baseHash của bản rejected vừa trả về.
    const unitBeforeRej = (await ok(call('GET', path))).current;
    const rejLesson = { ...lesson, id: `${unit.id}-qa-del-rej`, exercises: unit.lessons[0].exercises };
    const rejLessonDraft = (await save(unitBeforeRej, { ...unitBeforeRej.doc, lessons: [...unitBeforeRej.doc.lessons, rejLesson] })).current;
    const rejLessonSub = (await ok(call('POST', `${path}/submit`, { baseHash: rejLessonDraft.hash }))).current;
    const rejLessonRes = (await ok(call('POST', `${path}/reject`, { baseHash: rejLessonSub.hash, reason: 'xóa sau khi từ chối' }))).current;
    assert.equal((await call('DELETE', `${path}/lessons/${rejLesson.id}`, { baseHash: '0'.repeat(64) })).statusCode, 409);
    assert.equal((await call('DELETE', `${path}/lessons/${rejLesson.id}`, { baseHash: unitBeforeRej.hash })).statusCode, 404);
    await ok(call('DELETE', `${path}/lessons/${rejLesson.id}`, { baseHash: rejLessonRes.hash }));
    const afterRejLessonDel = await ok(call('GET', path));
    assert.ok(afterRejLessonDel.revisions.every(({ doc }) => !doc.lessons.some(({ id }) => id === rejLesson.id)));

    const unpubWord = (await ok(call('POST', '/items', { kind: 'word', doc: { vi: 'từ xóa sau từ chối', en: 'delete after reject' } }))).current;
    const unpubSub1 = (await ok(call('POST', `/items/${unpubWord.id}/submit`, { baseHash: unpubWord.hash }))).current;
    const unpubApp1 = (await ok(call('POST', `/items/${unpubWord.id}/approve`, { baseHash: unpubSub1.hash }))).current;
    const unpubDraft2 = (await ok(call('PUT', `/items/${unpubWord.id}`, { doc: { vi: 'từ sửa bị từ chối', en: 'rejected edit' }, baseRev: unpubApp1.rev, baseHash: unpubApp1.hash }))).current;
    const unpubSub2 = (await ok(call('POST', `/items/${unpubWord.id}/submit`, { baseHash: unpubDraft2.hash }))).current;
    const unpubRej2 = (await ok(call('POST', `/items/${unpubWord.id}/reject`, { baseHash: unpubSub2.hash, reason: 'bỏ mục' }))).current;
    await ok(call('DELETE', `/items/${unpubWord.id}`, { baseHash: unpubRej2.hash }));
    assert.equal((await call('GET', `/items/${unpubWord.id}`)).statusCode, 404);
  } finally {
    setContentSource(BUNDLED);
    await ctx.close();
  }
});

test('chương inactive chưa từng phát hành không bị kẹt bởi snapshot; deletionStatus báo rõ blockedBy', async (t) => {
  const blobDir = await mkdtemp(join(tmpdir(), 'admin-delete-inactive-unit-'));
  t.after(() => rm(blobDir, { recursive: true, force: true }));
  const ctx = await makeAdminApp({ BLOB_DIR: blobDir });
  try {
    const db = await ctx.db();
    await seedFromBundled(db);
    await grant(ctx, 'chu.inactive.thu', 'owner');
    const owner = bearer((await enrollFully(ctx, 'chu.inactive.thu')).accessToken);
    const call = (method, path, payload, headers = owner) => ctx.app.inject({ method, url: `/admin/v1/content${path}`, payload, headers });
    const ok = async (operation) => {
      const response = await operation;
      assert.equal(response.statusCode, 200, response.body);
      return response.json();
    };
    const approve = async (item) => {
      const sub = (await ok(call('POST', `/items/${item.id}/submit`, { baseHash: item.hash }))).current;
      return (await ok(call('POST', `/items/${item.id}/approve`, { baseHash: sub.hash }))).current;
    };

    const refExercises = BUNDLED.course.units[0].lessons[0].exercises.slice(0, 1);
    const createdUnit = (await ok(call('POST', '/items', {
      kind: 'unit',
      doc: {
        level: 'A1', title: 'Chương ẩn chưa phát hành', titleEn: 'Unpublished hidden unit', icon: '🧪',
        lessons: [{ id: 'u-inactive-l1', title: 'Bài ẩn 1', titleEn: 'Hidden lesson 1', exercises: refExercises }],
        testOut: [],
      },
    }))).current;
    // Đánh dấu inactive rồi duyệt, đưa vào vi-a1 và phát hành.
    const hiddenUnit = await approve((await ok(call('PUT', `/items/${createdUnit.id}`, {
      doc: { ...createdUnit.doc, inactive: true }, baseRev: createdUnit.rev, baseHash: createdUnit.hash,
    }))).current);
    const course0 = (await ok(call('GET', '/items/vi-a1'))).current;
    const courseWithUnit = await approve((await ok(call('PUT', '/items/vi-a1', {
      doc: { id: 'vi-a1', unitIds: [...course0.doc.unitIds, hiddenUnit.id] },
      baseRev: course0.rev, baseHash: course0.hash,
    }))).current);

    const rel1 = await ok(call('POST', '/release'));
    const [r1] = await db.select().from(schema.contentReleases).where(eq(schema.contentReleases.version, rel1.version));
    assert.equal(Object.hasOwn(r1.manifest.units, hiddenUnit.id), false);
    assert.equal(r1.snapshot.course.units.some((u) => u.id === hiddenUnit.id), true);

    // Còn nằm trong vi-a1 ⇒ deletionStatus báo item: true, reason: 'in_use', blockedBy chứa vi-a1, bài học vẫn xóa được.
    const blockedStatus = await ok(call('GET', `/items/${hiddenUnit.id}/deletion`));
    assert.equal(blockedStatus.item, true);
    assert.equal(blockedStatus.reason, 'in_use');
    assert.ok(blockedStatus.blockedBy.some((ref) => ref.from === 'vi-a1' && ref.to === hiddenUnit.id));
    assert.deepEqual(blockedStatus.lessons, ['u-inactive-l1']);
    assert.equal((await call('DELETE', `/items/${hiddenUnit.id}`, { baseHash: hiddenUnit.hash })).statusCode, 409);

    // Gỡ khỏi vi-a1 và duyệt vi-a1 ⇒ xóa hẳn được chương dù vẫn nằm trong snapshot v1.
    await approve((await ok(call('PUT', '/items/vi-a1', {
      doc: { id: 'vi-a1', unitIds: course0.doc.unitIds },
      baseRev: courseWithUnit.rev, baseHash: courseWithUnit.hash,
    }))).current);
    const readyStatus = await ok(call('GET', `/items/${hiddenUnit.id}/deletion`));
    assert.deepEqual(readyStatus, { item: true, lessons: ['u-inactive-l1'], blockedBy: [] });
    await ok(call('DELETE', `/items/${hiddenUnit.id}`, { baseHash: hiddenUnit.hash }));
    assert.equal((await call('GET', `/items/${hiddenUnit.id}`)).statusCode, 404);

    // Chương đã từng phát hành thật (active trong manifest v1) sau đó ẩn đi vẫn không được xóa hẳn.
    const bundledUnitId = BUNDLED.course.units[0].id;
    const bundledStatus = await ok(call('GET', `/items/${bundledUnitId}/deletion`));
    assert.equal(bundledStatus.item, false);
    assert.equal(bundledStatus.reason, 'published');
  } finally {
    setContentSource(BUNDLED);
    await ctx.close();
  }
});
