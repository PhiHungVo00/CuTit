import { isTraceLetter, type ContentKind } from '@vietlearning/contracts/course';
import { isRecord } from './json.js';

const exerciseField: Record<string, string> = {
  meaning: 'word', listen: 'word', fill: 'sentence', build: 'sentence', speak: 'sentence',
  situation: 'situation', story: 'story', assemble: 'syllable',
};

/** Chỉ thay mã tại trường tham chiếu, giữ nguyên chữ bài học có nội dung giống mã tạm. */
export function replaceReferences(
  kind: ContentKind, doc: Record<string, unknown>, ids: ReadonlyMap<string, string>,
  columns?: Map<string, string>
) {
  const next = structuredClone(doc);
  const resolve = (value: unknown, column: string) => {
    if (typeof value !== 'string') return value;
    const id = ids.get(value) ?? value;
    columns?.set(id, column);
    return id;
  };
  const field = (record: Record<string, unknown>, name: string, column = name) => {
    if (Object.hasOwn(record, name)) record[name] = resolve(record[name], column);
  };
  const exercises = (value: unknown, column: string) => {
    if (!Array.isArray(value)) return;
    for (const [index, item] of value.entries()) {
      if (!isRecord(item) || typeof item.type !== 'string') continue;
      const path = `${column}.${index}`;
      if (['teach', 'pickImage', 'listenPick'].includes(item.type) && isRecord(item.target)) {
        field(item.target, 'id', `${path}.target.id`);
      }
      if (Object.hasOwn(exerciseField, item.type)) {
        const name = exerciseField[item.type];
        field(item, name, `${path}.${name}`);
      }
      if (item.type === 'trace' && isTraceLetter(item.glyph)) field(item, 'glyph', `${path}.glyph`);
    }
  };
  switch (kind) {
    case 'course':
      if (Array.isArray(next.unitIds)) next.unitIds = next.unitIds.map((id) => resolve(id, 'unitIds'));
      break;
    case 'unit':
      if (Array.isArray(next.lessons)) {
        for (const [index, lesson] of next.lessons.entries()) {
          if (isRecord(lesson)) exercises(lesson.exercises, `lessons.${index}.exercises`);
        }
      }
      exercises(next.testOut, 'testOut');
      break;
    case 'word':
      field(next, 'image');
      break;
    case 'syllable':
      for (const name of ['image', 'onset', 'rime']) field(next, name);
      break;
    case 'story':
    case 'dialogue':
      field(next, 'unit');
      break;
  }
  return next;
}
