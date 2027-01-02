import { getCourse, testOutSupported } from '../lesson/contentData';

export interface CourseLesson {
  id: string;
  title: string;
  titleEn: string;
  questionCount: number;
  roleplay?: string;
}

export interface CourseUnit {
  id: string;
  level: 'A1';
  group?: 'intro';
  title: string;
  titleEn: string;
  hasTestOut: boolean;
  lessons: readonly CourseLesson[];
}

export function getCourseUnits(): CourseUnit[] {
  return getCourse().units.map(unit => ({
    id: unit.id,
    level: unit.level,
    group: unit.group,
    title: unit.title,
    titleEn: unit.titleEn,
    hasTestOut: testOutSupported(unit.id) && (unit.group !== 'intro' || unit.reviewed) &&
      unit.testOut.some(ref => ref.type !== 'teach' && ref.type !== 'trace' && ref.type !== 'traceLetter'),
    lessons: unit.lessons.map(lesson => ({
      id: lesson.id,
      title: lesson.title,
      titleEn: lesson.titleEn,
      questionCount: lesson.exercises.filter(ref => ref.type !== 'teach' && ref.type !== 'trace' && ref.type !== 'traceLetter').length,
      roleplay: lesson.roleplay,
    })),
  }));
}
