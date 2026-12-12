import { getCourse, findLesson, type Course, type ExerciseRef } from '@vietlearning/content';
import { expect, it } from 'vitest';
import { withTeachCards } from './teachCards';

const teach: ExerciseRef = { type: 'teach', target: { kind: 'word', id: 'w1' } };
const question: ExerciseRef = { type: 'meaning', word: 'w1', dir: 'vi-en' };

it('dạy w1 ngay trước lần hỏi đầu tiên và chỉ một lần trong khóa', () => {
  const lesson = findLesson('u1l1')!.lesson;
  const refs = withTeachCards(lesson);
  const index = refs.findIndex((ref) => ref.type === 'meaning' && ref.word === 'w1');
  expect(refs[index - 1]).toEqual(teach);
  const all = getCourse().units.flatMap(({ lessons }) => lessons.flatMap((entry) => withTeachCards(entry)));
  expect(all.filter((ref) => ref.type === 'teach' && ref.target.kind === 'word' && ref.target.id === 'w1')).toHaveLength(1);
});

it('giữ thẻ dạy viết tay và nguyên danh sách bài Nhập môn', () => {
  const original = findLesson('u1l1')!.unit;
  const manual = { ...original.lessons[0], exercises: [teach, question] };
  const oldCourse: Course = { ...getCourse(), units: [{ ...original, lessons: [manual] }] };
  expect(withTeachCards(manual, oldCourse)).toEqual([teach, question]);

  const intro = { ...manual, exercises: [question] };
  const introCourse: Course = { ...getCourse(), units: [{ ...original, group: 'intro', lessons: [intro] }] };
  expect(withTeachCards(intro, introCourse)).toEqual([question]);
});
