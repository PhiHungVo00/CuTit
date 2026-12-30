import { z } from 'zod';
import {
  ContentManifestSchema,
  SharedPackSchema,
  UnitPackSchema,
  type ContentManifest,
  type SharedPack,
} from '../../../../packages/contracts/src/course/bundle';
import { ExerciseRefSchema, LessonSchema, UnitSchema } from '../../../../packages/contracts/src/course/schema';
import { RN_APP_BUILD } from '../lesson/contentData';
import type { ContentBundle } from '../../../../packages/content/src/source';

export interface Release {
  manifest: ContentManifest;
  bundle: ContentBundle;
}

export function parseManifest(value: unknown): ContentManifest {
  const manifest = ContentManifestSchema.parse(value);
  if (manifest.version > 2_147_483_647) throw new Error('Unsupported release number');
  return manifest;
}

const fields = ['words', 'sentences', 'letters', 'rimes', 'syllables', 'media',
  'situations', 'stories', 'dialogues'] as const;

export function packHashes(manifest: ContentManifest): string[] {
  return [...new Set([manifest.shared.hash, ...Object.values(manifest.units).map(unit => unit.hash)])];
}

const rawExercises = z.array(z.unknown());
const rawUnitPack = UnitPackSchema.extend({
  unit: UnitSchema.extend({
    lessons: z.array(LessonSchema.extend({ exercises: rawExercises })),
    testOut: rawExercises,
  }),
});
const exerciseTypes = new Set<string>(ExerciseRefSchema.options.map(schema => schema.shape.type.value));
const typedExercises = z.array(ExerciseRefSchema);

function exercisesForBuild(refs: unknown[], minimumBuild: number) {
  // Chỉ bỏ qua dạng mới trong bài mà manifest đã khóa đối với build này.
  return typedExercises.parse(minimumBuild > RN_APP_BUILD ? refs.filter(ref => {
    const type = (ref as { type?: unknown } | null)?.type;
    return typeof type !== 'string' || !type || exerciseTypes.has(type);
  }) : refs);
}

export function assembleRelease(manifest: ContentManifest, packs: ReadonlyMap<string, string>): Release {
  const read = (hash: string): unknown => JSON.parse(packs.get(hash) ?? '');
  const shared = SharedPackSchema.parse(read(manifest.shared.hash));
  const parts: SharedPack[] = [shared];
  const orders = new Set<number>();
  const lessons = new Set<string>();
  const units = Object.entries(manifest.units).sort(([, a], [, b]) => a.order - b.order).map(([id, entry]) => {
    const { unit, items } = rawUnitPack.parse(read(entry.hash));
    if (unit.id !== id || orders.has(entry.order) || Object.keys(entry.lessons).length !== unit.lessons.length) {
      throw new Error('Inconsistent unit pack');
    }
    orders.add(entry.order);
    for (const lesson of unit.lessons) {
      if (!Object.hasOwn(entry.lessons, lesson.id) || lessons.has(lesson.id)) throw new Error('Inconsistent lesson index');
      lessons.add(lesson.id);
    }
    parts.push(items);
    return {
      ...unit,
      lessons: unit.lessons.map(lesson => ({
        ...lesson, exercises: exercisesForBuild(lesson.exercises, entry.lessons[lesson.id]),
      })),
      testOut: exercisesForBuild(unit.testOut, entry.testOut),
    };
  });

  const items = <K extends typeof fields[number]>(key: K): NonNullable<SharedPack[K]> => {
    const list = parts.flatMap<{ id: string }>(part => part[key] ?? []);
    if (new Set(list.map(item => item.id)).size !== list.length) throw new Error('Duplicate content ID');
    return list.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true })) as NonNullable<SharedPack[K]>;
  };
  const bundle: ContentBundle = {
    ...shared,
    course: { id: 'vi-a1', units },
    words: items('words'), sentences: items('sentences'), letters: items('letters'),
    rimes: items('rimes'), syllables: items('syllables'), media: items('media'),
    situations: items('situations'), stories: items('stories'), dialogues: items('dialogues'),
  };
  // Trang do quản trị soạn nằm ở hai trường (cũ và mới thêm); ghép lại như web, trùng mã thì lấy mục đầu.
  const pages = [...(shared.appPages ?? []), ...(shared.extraAppPages ?? [])].filter(page => page.reviewed);
  if (pages.length) bundle.appPages = pages.filter((page, index) => pages.findIndex(other => other.id === page.id) === index);
  for (const sentence of bundle.sentences) {
    if (!sentence.accepted[0]?.length ||
        sentence.accepted.some(order => order.some(index => index >= sentence.tokens.length))) {
      throw new Error('Invalid sentence order');
    }
  }
  return { manifest, bundle };
}
