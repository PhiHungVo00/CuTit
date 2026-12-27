import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { getContentSource, getCourse, getDialogues, findLesson, setContentSource, setLessonMinBuilds, setRuntimeAppBuild, setTestOutMinBuilds, type Lesson } from '@vietlearning/content';
import { hasUnsupportedLessons, lessonVisible, unitVisible } from './visibility';
import { introSkipped, lessonStatuses, nextLesson, unitProgress } from './pathModel';
import { lessonAfter, lessonHref } from './lessonHref';
import { badgeFacts } from '../motivation/facts';

const rec = { best: 1, times: 1, at: '2026-11-21T10:00:00.000Z' };
const hideRoleplay = (l: Lesson) => lessonVisible(l, false);
const showAll = (l: Lesson) => lessonVisible(l, true);
const allDone = Object.fromEntries(getCourse().units.flatMap((u) => u.lessons.map((l) => [l.id, rec])));
const unitOne = findLesson('u1l1')!.unit;
const released = { ...getCourse(), units: getCourse().units.filter((unit) => unitVisible(unit, false)) };

describe('tình huống đã duyệt hiện ở bản phát hành', () => {
  const done4 = { u1l1: rec, u1l2: rec, u1l3: rec, u1l4: rec };

  it('ba kịch bản thật đều đã duyệt: bài tình huống hiện, tính vào unit và là bài kế tiếp', () => {
    expect(getDialogues().map((d) => [d.id, d.reviewed])).toEqual([['d-u1', true], ['d-u2', true], ['d-u3', true]]);
    for (const id of ['u1l5', 'u2l5', 'u3l5']) expect(lessonVisible(findLesson(id)!.lesson, false)).toBe(true);
    expect(unitProgress(unitOne, done4, hideRoleplay)).toEqual({ done: 4, total: 5 });
    expect(nextLesson(getCourse(), done4, {}, hideRoleplay).id).toBe('u1l5');
    expect(badgeFacts(getCourse(), hideRoleplay).units.find(({ id }) => id === 'u1')?.lessonIds).toContain('u1l5');
  });

  it('không dùng hội thoại khác khi đổi mã kịch bản của bài', () => {
    const bundled = getContentSource();
    const lesson = findLesson('u1l5')!.lesson;
    const changed = { ...lesson, roleplay: 'sc-new' };
    expect(lessonVisible(changed, false)).toBe(false);
    setContentSource({
      ...bundled,
      dialogues: [...bundled.dialogues, { ...bundled.dialogues[0], id: 'new-dialogue', aiScenarioId: 'sc-new' }],
    });
    try {
      expect(lessonVisible(changed, false)).toBe(true);
    } finally {
      setContentSource(bundled);
    }
  });
});

it('bỏ qua chương và bài đã ngừng, dùng lại tiến độ theo mã khi bật lại', () => {
  const first = unitOne.lessons[0];
  const inactiveLesson = { ...first, inactive: true as const };
  const inactiveUnit = { ...unitOne, inactive: true as const };
  const allLessonsInactiveUnit = { ...unitOne, lessons: unitOne.lessons.map((l) => ({ ...l, inactive: true as const })) };
  expect(unitVisible(inactiveUnit, true)).toBe(false);
  expect(unitVisible(allLessonsInactiveUnit, true)).toBe(false);
  expect(lessonVisible(inactiveLesson, true)).toBe(false);
  expect(lessonAfter({ id: 'vi-a1', units: [inactiveUnit] }, first.id)).toBeNull();
  const done = { [first.id]: rec };
  const course = { id: 'vi-a1', units: [unitOne] };
  const withInactive = { ...course, units: [{ ...unitOne, lessons: [inactiveLesson, ...unitOne.lessons.slice(1)] }] };
  expect(lessonStatuses(withInactive, done, {})[first.id]).toBeUndefined();
  expect(lessonStatuses(course, done, {})[first.id]).toBe('done');
  expect(introSkipped({ id: 'vi-a1', units: [inactiveUnit] }, done, {}, false)).toBe(false);
  expect(introSkipped(withInactive, done, {}, false)).toBe(false);
});

describe('tình huống chưa duyệt không khóa tiến độ (Review Focus 4)', () => {
  // Kịch bản thật đã duyệt: dùng bản sao có reviewed:false để giữ kiểm luật ẩn kịch bản nháp.
  const bundled = getContentSource();
  beforeAll(() => setContentSource({ ...bundled, dialogues: bundled.dialogues.map((d) => ({ ...d, reviewed: false })) }));
  afterAll(() => setContentSource(bundled));

  it('bài thường luôn hiện; bài tình huống hiện khi có kịch bản đã duyệt hoặc được cho xem nháp', () => {
    expect(lessonVisible(findLesson('u1l1')!.lesson, false)).toBe(true);
    const rp = findLesson('u1l5')!.lesson;
    expect(lessonVisible(rp, true)).toBe(true);
    expect(lessonVisible(rp, false)).toBe(false);
  });

  it('mọi bài đều mở /bai-hoc (tình huống không còn chuyển sang /nhap-vai)', () => {
    expect(lessonHref(findLesson('u1l5')!.lesson)).toBe('/bai-hoc/u1l5');
  });

  it('ẩn: unit 1 xong 4/4 dù 5 bài (không bao giờ 5/4), kể cả người dùng cũ đã có u1l5 trong kho', () => {
    const done4 = { u1l1: rec, u1l2: rec, u1l3: rec, u1l4: rec };
    expect(unitProgress(unitOne, done4, hideRoleplay)).toEqual({ done: 4, total: 4 });
    expect(unitProgress(unitOne, { ...done4, u1l5: rec }, hideRoleplay)).toEqual({ done: 4, total: 4 });
    expect(unitProgress(unitOne, done4, showAll)).toEqual({ done: 4, total: 5 });
  });

  it('ẩn: “Học tiếp” nhảy qua bài tình huống; học hết thì trỏ bài cuối còn hiện, không phải bài ẩn', () => {
    const done4 = { u1l1: rec, u1l2: rec, u1l3: rec, u1l4: rec };
    expect(nextLesson(getCourse(), done4, {}, hideRoleplay).id).toBe('u2l1');
    expect(nextLesson(getCourse(), done4, {}, showAll).id).toBe('u1l5');
    expect(nextLesson(getCourse(), allDone, {}, hideRoleplay).id).toBe('u3l4');
    const { u1l5: _drop, u2l5: _d2, u3l5: _d3, ...noRoleplay } = allDone;
    expect(nextLesson(getCourse(), noRoleplay, {}, hideRoleplay).id).toBe('u3l4');
  });

  it('ẩn: bài ẩn không có trạng thái trên lộ trình; lối “bỏ qua” bài kế tiếp cũng bỏ bài ẩn', () => {
    const st = lessonStatuses(released, {}, {}, hideRoleplay);
    expect(st.u1l5).toBeUndefined();
    expect(st.u0al1).toBe('next');
    expect(st.u1l1).toBe('open');
    expect(lessonAfter(getCourse(), 'u1l4', hideRoleplay)?.id).toBe('u2l1');
    expect(lessonAfter(getCourse(), 'u3l4', hideRoleplay)).toBeNull();
  });

  it('chủ đề Nhập môn đã duyệt hiện ở bản phát hành và mở được “a và o”', () => {
    const unit = findLesson('u0al1')!.unit;
    expect(unitVisible(unit, false)).toBe(true);
    expect(lessonVisible(findLesson('u0al1')!.lesson, false)).toBe(true);
  });

  it('huy hiệu unit đạt được khi bài tình huống bị ẩn (không đòi bài ẩn)', () => {
    expect(badgeFacts(getCourse(), hideRoleplay).units.find(({ id }) => id === 'u1')?.lessonIds).not.toContain('u1l5');
    expect(badgeFacts(getCourse(), showAll).units.find(({ id }) => id === 'u1')?.lessonIds).toContain('u1l5');
  });
});

describe('bài cần bản app mới hơn (minAppBuild > build) bị ẩn, không khóa tiến độ', () => {
  afterEach(() => {
    setRuntimeAppBuild(0);
    setLessonMinBuilds({});
    setTestOutMinBuilds({});
  });
  const need = () => {
    setRuntimeAppBuild(5);
    setLessonMinBuilds({ u1l2: 9 });
  };

  it('bài có minAppBuild > build không hiện; bản dev (build 0) hiện hết', () => {
    const l2 = findLesson('u1l2')!.lesson;
    need();
    expect(lessonVisible(l2, true)).toBe(false);
    expect(lessonVisible(findLesson('u1l1')!.lesson, true)).toBe(true);
    setRuntimeAppBuild(0);
    expect(lessonVisible(l2, true)).toBe(true);
  });

  it('nextLesson bỏ qua bài ẩn; tiến độ unit tính trên các bài còn lại', () => {
    need();
    const done1 = { u1l1: rec };
    expect(nextLesson(getCourse(), done1, {}, showAll).id).toBe('u1l3');
    expect(unitProgress(unitOne, done1, showAll)).toEqual({ done: 1, total: 4 });
    expect(lessonStatuses(released, {}, {}, showAll).u1l2).toBeUndefined();
  });

  it('unit chỉ ẩn khi mọi bài bị ẩn', () => {
    need();
    expect(unitVisible(unitOne, true)).toBe(true);
    setLessonMinBuilds(Object.fromEntries(unitOne.lessons.map((l) => [l.id, 9])));
    expect(unitVisible(unitOne, true)).toBe(false);
    expect(hasUnsupportedLessons(getCourse().units)).toBe(true);
  });
});
