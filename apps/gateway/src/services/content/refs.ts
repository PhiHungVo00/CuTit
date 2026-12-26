import type { ContentBundle } from '@vietlearning/content';
import type { ContentKind, ExerciseRef } from '@vietlearning/contracts/course';

export interface Ref {
  kind: ContentKind;
  id: string;
}

/** Mã âm đầu/vần có thể là chữ cái (`l*`) hoặc vần (`r*`) */
const letterOrRime = (id: string): Ref => ({ kind: id.startsWith('l') ? 'letter' : 'rime', id });

/**
 * Mọi tham chiếu tới mục NỘI DUNG của một ExerciseRef. Bảng `switch` có nhánh `never`: thêm dạng bài mới
 * vào `ExerciseRefSchema` mà quên ở đây thì trình biên dịch báo lỗi. Cặp xưng hô (`h*`) và từ phương ngữ (`d*`)
 * nằm ngoài kho soạn được (A6/A7) nên không tính.
 */
export function exerciseRefs(ref: ExerciseRef): Ref[] {
  switch (ref.type) {
    case 'meaning':
    case 'listen':
      return [{ kind: 'word', id: ref.word }];
    case 'tone':
      // `word` của bài luyện thanh là chữ đọc thẳng, không phải mã từ
      return [];
    case 'fill':
    case 'build':
    case 'speak':
      return [{ kind: 'sentence', id: ref.sentence }];
    case 'pronoun':
    case 'dialect':
      return [];
    case 'situation':
      return [{ kind: 'situation', id: ref.situation }];
    case 'story':
      return [{ kind: 'story', id: ref.story }];
    case 'teach':
    case 'pickImage':
    case 'listenPick':
      return [{ kind: ref.target.kind, id: ref.target.id }];
    case 'assemble':
      return [{ kind: 'syllable', id: ref.syllable }];
    case 'trace':
      // nét mẫu nằm trong app, không phải mục nội dung
      return [];
    default: {
      const unreachable: never = ref;
      throw new Error(`Dạng bài chưa được xử lý ở collectRefs: ${JSON.stringify(unreachable)}`);
    }
  }
}

/** Liệt kê mọi tham chiếu của một mục (đi qua mọi trường mang mã của loại đó). */
export function collectRefs(kind: ContentKind, doc: unknown): Ref[] {
  const d = doc as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  switch (kind) {
    case 'course':
      return (d.unitIds as string[]).map((id) => ({ kind: 'unit' as const, id }));
    case 'unit':
      return [
        ...(d.lessons as { exercises: ExerciseRef[] }[]).flatMap((l) => l.exercises.flatMap(exerciseRefs)),
        ...(d.testOut as ExerciseRef[]).flatMap(exerciseRefs)
      ];
    case 'word':
      return d.image ? [{ kind: 'media', id: d.image }] : [];
    case 'syllable':
      return [
        ...(d.onset ? [{ kind: 'letter' as const, id: d.onset as string }] : []),
        letterOrRime(d.rime),
        ...(d.image ? [{ kind: 'media' as const, id: d.image as string }] : [])
      ];
    case 'story':
    case 'dialogue':
      return [{ kind: 'unit', id: d.unit }];
    case 'sentence':
    case 'letter':
    case 'rime':
    case 'media':
    case 'situation':
      return [];
  }
}

const KIND_FIELDS: Record<Exclude<ContentKind, 'course'>, keyof Omit<ContentBundle, 'course'> | 'units'> = {
  unit: 'units',
  word: 'words',
  sentence: 'sentences',
  letter: 'letters',
  rime: 'rimes',
  syllable: 'syllables',
  media: 'media',
  situation: 'situations',
  story: 'stories',
  dialogue: 'dialogues'
};

/** Mọi mục của bundle theo loại (course là một mục duy nhất, dựng từ thứ tự unit). */
export function bundleEntries(bundle: ContentBundle): { kind: ContentKind; id: string; doc: unknown }[] {
  const out: { kind: ContentKind; id: string; doc: unknown }[] = [
    { kind: 'course', id: bundle.course.id, doc: { id: bundle.course.id, unitIds: bundle.course.units.map((u) => u.id) } }
  ];
  for (const [kind, field] of Object.entries(KIND_FIELDS)) {
    const list = field === 'units' ? bundle.course.units : (bundle[field] as { id: string }[]);
    for (const doc of list) out.push({ kind: kind as ContentKind, id: doc.id, doc });
  }
  return out;
}

/** Tham chiếu trỏ tới mục không có trong bundle. `from` = mã mục chứa tham chiếu, `to` = mã đích. */
export function brokenRefs(bundle: ContentBundle): { from: string; to: string }[] {
  const entries = bundleEntries(bundle);
  const exists = new Set(entries.map((e) => `${e.kind}:${e.id}`));
  const out: { from: string; to: string }[] = [];
  for (const e of entries) {
    for (const r of collectRefs(e.kind, e.doc)) {
      if (!exists.has(`${r.kind}:${r.id}`)) out.push({ from: e.id, to: r.id });
    }
  }
  return out;
}
