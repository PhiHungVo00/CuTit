import { describe, expect, it } from 'vitest';
import { getCourse, findLesson, type Unit } from '@vietlearning/content';
import { introSkipped, lessonStatuses, nextLesson, testOutResult, unitProgress, weakestTone } from './pathModel';
import { unitVisible } from './visibility';
import { lessonAfter } from './lessonHref';

const rec = { best: 1, times: 1, at: '2026-11-17T10:00:00.000Z' };
const released = { ...getCourse(), units: getCourse().units.filter((unit) => unitVisible(unit, false)) };

describe('pathModel', () => {
  it('người mới: bài đầu là “a và o” của Nhập môn, mọi bài khác vẫn mở (không khóa cứng)', () => {
    const st = lessonStatuses(released, {}, {});
    expect(st.u0al1).toBe('next');
    expect(st.u1l1).toBe('open');
    expect(st.u1l2).toBe('open');
    expect(st.u3l4).toBe('open');
    expect(Object.values(st).filter((x) => x === 'next')).toHaveLength(1);
    expect(nextLesson(released, {}, {}).id).toBe('u0al1');
  });

  it('đã học qua u1 hoặc bỏ qua Nhập môn: không kéo về Nhập môn nhưng chủ đề vẫn mở', () => {
    const old = lessonStatuses(released, { u1l1: rec }, {});
    expect(old.u0al1).toBe('open');
    expect(old.u0cl1).toBe('open');
    expect(old.u1l2).toBe('next');
    expect(nextLesson(released, { u1l1: rec }, {}).id).toBe('u1l2');

    const skipped = lessonStatuses(released, {}, {}, undefined, true);
    expect(skipped.u0al1).toBe('open');
    expect(skipped.u0cl1).toBe('open');
    expect(skipped.u1l1).toBe('next');
    expect(nextLesson(released, {}, {}, undefined, true).id).toBe('u1l1');

    const passedU1 = Object.fromEntries(findLesson('u1l1')!.unit.lessons.map((l) => [l.id, rec]));
    expect(nextLesson(released, passedU1, {}).id).toBe('u2l1');
  });

  it('đi tiếp qua Dấu thanh, Phụ âm và bốn chương vần trước u1', () => {
    const done = Object.fromEntries(released.units[0].lessons.map(({ id }) => [id, rec]));
    expect(nextLesson(released, done, {}).id).toBe('u0bl1');
    expect(lessonAfter(released, 'u0al6')?.id).toBe('u0al7');
    expect(lessonAfter(released, 'u0al7')?.id).toBe('u0bl1');
    expect(lessonAfter(released, 'u0bl6')?.id).toBe('u0cl1');
    expect(lessonAfter(released, 'u0cl12')?.id).toBe('u0dl1');
    expect(lessonAfter(released, 'u0gl8')?.id).toBe('u1l1');
    for (const unit of released.units.filter(({ group }) => group === 'intro')) {
      for (const { id } of unit.lessons) done[id] = rec;
    }
    expect(nextLesson(released, done, {}).id).toBe('u1l1');
  });

  it.each(['u1', 'u2', 'u3'])('đang học %s thì Học tiếp ở chương đó khi có đủ bảy chương Nhập môn', (unitId) => {
    const earlier = released.units.filter(({ id, group }) => group !== 'intro' && id < unitId);
    const done = Object.fromEntries([
      ...earlier.flatMap(({ lessons }) => lessons.map(({ id }) => [id, rec])),
      [`${unitId}l1`, rec],
    ]);
    const statuses = lessonStatuses(released, done, {});
    expect(nextLesson(released, done, {}).id).toBe(`${unitId}l2`);
    expect(statuses[`${unitId}l1`]).toBe('done');
    expect(statuses[`${unitId}l2`]).toBe('next');
    for (const id of ['u0bl1', 'u0dl1', 'u0el1', 'u0fl1', 'u0gl1']) expect(statuses[id]).toBe('open');
  });

  it('giữ các bài Nguyên âm và Phụ âm đã xong, tiếp tục ở bài Dấu thanh chưa học', () => {
    const oldIntro = released.units.filter(({ id }) => id === 'u0a' || id === 'u0c');
    const doneIds = oldIntro.flatMap(({ lessons }) => lessons.map(({ id }) => id));
    const done = Object.fromEntries(doneIds.map((id) => [id, rec]));
    const statuses = lessonStatuses(released, done, {});
    expect(nextLesson(released, done, {}).id).toBe('u0bl1');
    expect(statuses.u0bl1).toBe('next');
    expect(Object.keys(statuses).filter((id) => statuses[id] === 'done')).toEqual(doneIds);
    expect(oldIntro.map((unit) => unitProgress(unit, done))).toEqual([
      { done: 7, total: 7 }, { done: 12, total: 12 },
    ]);
  });

  it('xong u1l1 => u1l2 là tiếp theo; học nhảy cóc vẫn chọn bài chưa xong đầu tiên', () => {
    expect(nextLesson(getCourse(), { u1l1: rec }, {}).id).toBe('u1l2');
    expect(nextLesson(getCourse(), { u1l1: rec, u1l3: rec }, {}).id).toBe('u1l2');
    expect(lessonStatuses(getCourse(), { u1l1: rec }, {}).u1l1).toBe('done');
  });

  it('vượt chủ đề đổi Học tiếp nhưng không tính bài đã bỏ qua là đã làm', () => {
    const st = lessonStatuses(getCourse(), { u1l1: rec }, { u1: '2026-11-17' });
    const unit = findLesson('u1l1')!.unit;
    expect(st.u1l1).toBe('done');
    expect(st.u1l2).toBe('skipped');
    expect(st.u2l1).toBe('next');
    expect(nextLesson(getCourse(), {}, { u1: '2026-11-17' }).id).toBe('u2l1');
    expect(unitProgress(unit, { u1l1: rec })).toEqual({ done: 1, total: 5 });
  });

  it('xong hết khóa => “Học tiếp” trỏ bài cuối để ôn lại', () => {
    const all = Object.fromEntries(getCourse().units.flatMap((u) => u.lessons.map((l) => [l.id, rec])));
    expect(nextLesson(getCourse(), all, {}).id).toBe('u3l5');
  });

  it('thanh yếu nhất: điểm trung bình thấp nhất, chưa luyện => null', () => {
    expect(weakestTone({ sac: { n: 2, sum: 120 }, hoi: { n: 1, sum: 40 } })).toBe('hoi');
    expect(weakestTone({})).toBeNull();
    expect(weakestTone({ sac: { n: 0, sum: 0 } })).toBeNull();
  });
});

describe('lộ trình có Nhập môn', () => {
  const oldUnit = getCourse().units.find(({ id }) => id === 'u1')!;
  const introUnit = (id: string): Unit => ({
    ...oldUnit, id, group: 'intro',
    lessons: [{ ...oldUnit.lessons[0], id: `${id}l1` }],
  });
  const course = { id: getCourse().id, units: [introUnit('u0a'), introUnit('u0b'), oldUnit] };

  it('chưa có tiến độ và chưa chọn bỏ qua thì bắt đầu với Nhập môn', () => {
    expect(nextLesson(course, {}, {}, undefined, false).id).toBe('u0al1');
  });

  it('đã học bài cũ hoặc tự chọn bỏ qua thì Học tiếp dẫn đến đúng bài cũ', () => {
    expect(nextLesson(course, { u1l1: rec }, {}).id).toBe('u1l2');
    expect(nextLesson(course, {}, {}, undefined, true).id).toBe('u1l1');
    expect(lessonStatuses(course, {}, {}, undefined, true)).toMatchObject({ u0al1: 'open', u1l1: 'next' });
    expect(introSkipped(course, {}, { u1: '2026-11-17' }, false)).toBe(true);
  });

  it('chỉ đánh dấu bỏ qua các bài thuộc chính đợt Nhập môn đã vượt', () => {
    expect(lessonStatuses(course, {}, { u0a: '2026-11-17' })).toMatchObject({ u0al1: 'skipped', u0bl1: 'next' });
  });
});

it.each([
  [10, 8, true, true, 80],
  [10, 7, true, false, 70],
  [9, 9, false, false, 90],
  [0, 0, false, false, 0]
] as const)('đề 10 câu: đã trả lời %i, đúng %i; đủ đề %s, vượt %s', (total, firstTryCorrect, complete, passed, pct) => {
  expect(testOutResult(10, { total, firstTryCorrect })).toEqual({ complete, passed, pct });
});
