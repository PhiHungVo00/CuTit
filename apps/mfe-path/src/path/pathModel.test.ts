import { describe, expect, it } from 'vitest';
import { getCourse, findLesson, type Unit } from '@vietlearning/content';
import { introSkipped, lessonStatuses, nextLesson, unitProgress, weakestTone } from './pathModel';
import { unitVisible } from './visibility';

const rec = { best: 1, times: 1, at: '2026-11-17T10:00:00.000Z' };
const released = { ...getCourse(), units: getCourse().units.filter((unit) => unitVisible(unit, false)) };

describe('pathModel', () => {
  it('người mới: bài đầu là “tiếp theo”, mọi bài khác vẫn mở (không khóa cứng)', () => {
    const st = lessonStatuses(released, {}, {});
    expect(st.u1l1).toBe('next');
    expect(st.u1l2).toBe('open');
    expect(st.u3l4).toBe('open');
    expect(Object.values(st).filter((x) => x === 'next')).toHaveLength(1);
    expect(nextLesson(released, {}, {}).id).toBe('u1l1');
  });

  it('xong u1l1 => u1l2 là tiếp theo; học nhảy cóc vẫn chọn bài chưa xong đầu tiên', () => {
    expect(nextLesson(getCourse(), { u1l1: rec }, {}).id).toBe('u1l2');
    expect(nextLesson(getCourse(), { u1l1: rec, u1l3: rec }, {}).id).toBe('u1l2');
    expect(lessonStatuses(getCourse(), { u1l1: rec }, {}).u1l1).toBe('done');
  });

  it('vượt unit => mọi bài của unit tính là xong, tiếp theo là unit sau', () => {
    const st = lessonStatuses(getCourse(), {}, { u1: '2026-11-17' });
    const unit = findLesson('u1l1')!.unit;
    expect(unit.lessons.every((l) => st[l.id] === 'done')).toBe(true);
    expect(nextLesson(getCourse(), {}, { u1: '2026-11-17' }).id).toBe('u2l1');
    expect(unitProgress(unit, {}, { u1: 'x' })).toEqual({ done: 5, total: 5 });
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

  it('chỉ tính hoàn thành các bài thuộc chính đợt Nhập môn đã vượt', () => {
    expect(lessonStatuses(course, {}, { u0a: '2026-11-17' })).toMatchObject({ u0al1: 'done', u0bl1: 'next' });
  });
});
