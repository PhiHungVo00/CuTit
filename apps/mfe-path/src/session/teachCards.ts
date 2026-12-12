import { getCourse, isIntroUnit, type Course, type ExerciseRef, type Lesson } from '@vietlearning/content';

function wordAsked(ref: ExerciseRef): string | undefined {
  if (ref.type === 'meaning' || ref.type === 'listen') return ref.word;
  if (ref.type === 'pickImage' && ref.target.kind === 'word') return ref.target.id;
}

function indexFirstWordUse(course: Course) {
  const first = new Map<string, { lessonId: string; index: number }>();
  const introLessons = new Set<string>();
  for (const unit of course.units) {
    for (const lesson of unit.lessons) {
      if (isIntroUnit(unit)) introLessons.add(lesson.id);
      lesson.exercises.forEach((ref, index) => {
        const word = wordAsked(ref);
        if (word && !first.has(word)) first.set(word, { lessonId: lesson.id, index });
      });
    }
  }
  return { first, introLessons };
}

const defaultIndex = indexFirstWordUse(getCourse());

export function withTeachCards(lesson: Lesson, course: Course = getCourse()): ExerciseRef[] {
  const { first, introLessons } = course === getCourse() ? defaultIndex : indexFirstWordUse(course);
  if (introLessons.has(lesson.id)) return lesson.exercises;

  const taught = new Set(lesson.exercises.flatMap((ref) =>
    ref.type === 'teach' && ref.target.kind === 'word' ? [ref.target.id] : [],
  ));
  return lesson.exercises.flatMap<ExerciseRef>((ref, index) => {
    const word = wordAsked(ref);
    if (!word || taught.has(word)) return [ref];
    const position = first.get(word);
    if (position?.lessonId !== lesson.id || position.index !== index) return [ref];
    return [{ type: 'teach', target: { kind: 'word', id: word } }, ref];
  });
}
