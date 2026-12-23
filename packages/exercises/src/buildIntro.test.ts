import { expect, it, vi } from 'vitest';
import { findLetter, findMedia, getContentSource, getCourse, getLetters, getSyllables, introPieceIds, setContentSource, type ExerciseRef } from '@vietlearning/content';
import { learnerStore } from '@vietlearning/state';
import { buildItem, isResolvable, parseRefKey, refKey } from './build';

vi.mock('@vietlearning/content', async (importOriginal) => {
  const content = await importOriginal<typeof import('@vietlearning/content')>();
  return { ...content, findMedia: vi.fn(content.findMedia) };
});

const introUnits = getCourse().units.filter(unit => unit.group === 'intro');
const introRefs = (unit: (typeof introUnits)[number]) => [
  ...unit.lessons.flatMap(lesson => lesson.exercises), ...unit.testOut,
];

it('kiểm câu chọn theo đúng thứ tự bảy chương Nhập môn', () => {
  expect(introUnits.map(unit => unit.id)).toEqual(['u0a', 'u0b', 'u0c', 'u0d', 'u0e', 'u0f', 'u0g']);
});

it.each(introUnits)('câu chọn ở $id đủ ba lựa chọn và không lẫn chữ hoặc tiếng đồng âm khi nghe', (unit) => {
  const groups = ['i y', 'c k q', 'g gh', 'ng ngh', 'd gi r', 's x', 'ch tr'].map(group => group.split(' '));
  const soundKey = (glyph: string) => groups.find(group => group.includes(glyph))?.[0] ?? glyph;
  const glyph = (id: string) => getLetters().find(letter => letter.id === id)?.glyph ?? id;
  const syllableKey = (text: string) => {
    const entry = getSyllables().find(syllable => syllable.text === text)!;
    return [entry.onset && soundKey(glyph(entry.onset)), soundKey(glyph(entry.rime)), entry.tone].join('/');
  };
  const keys = { letter: soundKey, syllable: syllableKey, rime: (text: string) => text.normalize('NFC') };
  for (const ref of introRefs(unit)) {
    if (ref.type !== 'listenPick' && ref.type !== 'pickImage') continue;
    if (ref.target.kind === 'word') throw new Error('Cần câu chọn chữ, tiếng hoặc vần');
    const key = keys[ref.target.kind];
    for (let seed = 1; seed <= 30; seed++) {
      const item = buildItem(ref, seed);
      if (item.kind !== 'choice') throw new Error('Cần câu chọn');
      if (ref.type === 'pickImage') {
        expect(item.variant, item.key).toBe('pickImage');
        expect(findMedia(item.image!)?.file, item.key).toBeTruthy();
        expect(item.options, item.key).toHaveLength(4);
      } else {
        expect(item.options.length, item.key).toBeGreaterThanOrEqual(3);
      }
      expect(new Set(item.options).size, item.key).toBe(item.options.length);
      expect(item.options, item.key).toContain(item.answer);
      if (item.variant === 'listenPick' || (item.image && !findMedia(item.image)?.file)) {
        expect(new Set(item.options.map(key)).size, item.key).toBe(item.options.length);
      } else {
        expect(item.options.filter(option => key(option) === key(item.answer)), item.key).toEqual([item.answer]);
      }
    }
  }
});

it.each(['north', 'central', 'south'] as const)('nghe chọn vần không có phương án đồng âm theo giọng %s', (dialect) => {
  const sameSound = new Map([['yêu', 'iêu'], ['yên', 'iên']]);
  if (dialect === 'north') {
    sameSound.set('ưu', 'iu');
    sameSound.set('ươu', 'iêu');
  } else {
    for (const [left, right] of [
      ['inh', 'in'], ['ênh', 'ên'], ['ich', 'it'], ['êch', 'êt'], ['iêm', 'im'], ['iêp', 'ip'],
      ['iêu', 'iu'], ['uôi', 'ui'], ['ươi', 'ưi'], ['uôm', 'um'], ['ươm', 'ưm'],
    ]) sameSound.set(left, right);
  }
  const sound = (text: string) => {
    const common = sameSound.get(text) ?? text;
    const local = sameSound.get(common) ?? common;
    return dialect === 'north' ? local : local.replace(/ng$/u, 'n').replace(/c$/u, 't');
  };
  const { dialect: previous } = learnerStore.getState().preferences;
  learnerStore.getState().setPreferences({ dialect });
  try {
    for (const ref of introUnits.flatMap(introRefs)) {
      if (ref.type !== 'listenPick' || ref.target.kind !== 'rime') continue;
      for (let seed = 1; seed <= 30; seed++) {
        const item = buildItem(ref, seed);
        if (item.kind !== 'choice') throw new Error('Cần câu nghe chọn vần');
        expect(item.options.map(sound), `${item.key}: ${item.options.join(', ')}`)
          .toHaveLength(new Set(item.options.map(sound)).size);
      }
    }
  } finally {
    learnerStore.getState().setPreferences({ dialect: previous });
  }
});

it('ghép tiếng Nhập môn có ba mảnh thanh khác nhau và đủ mảnh âm đầu, vần đã học', () => {
  for (const ref of introUnits.flatMap(introRefs)) {
    if (ref.type !== 'assemble') continue;
    const syllable = getSyllables().find(({ id }) => id === ref.syllable)!;
    const available = introPieceIds(syllable);
    for (let seed = 1; seed <= 30; seed++) {
      const item = buildItem(ref, seed);
      if (item.kind !== 'assemble') throw new Error('Cần bài ghép tiếng');
      const { onsets, rimes, tones } = item.pieces;
      const onset = syllable.onset ?? '';
      expect(onsets.filter(piece => piece === onset), item.key).toEqual([onset]);
      expect(rimes.filter(piece => piece === syllable.rime), item.key).toEqual([syllable.rime]);
      expect(tones.filter(piece => piece === syllable.tone), item.key).toEqual([syllable.tone]);
      expect(new Set(onsets).size, item.key).toBe(onsets.length);
      expect(new Set(rimes).size, item.key).toBe(rimes.length);
      expect(new Set(tones).size, item.key).toBe(tones.length);
      expect(onsets, item.key).toHaveLength(Math.min(3, new Set([...available.onsets, onset]).size));
      expect(rimes, item.key).toHaveLength(Math.min(3, new Set(available.rimes).size));
      expect(tones, item.key).toHaveLength(3);
    }
  }
});

it('lọc tiếng đồng âm trong nhóm cùng vần, kể cả khi hai tiếng đều là nhiễu', () => {
  const original = getContentSource();
  const onset = (glyph: string) => original.letters.find(letter => letter.glyph === glyph)!.id;
  const twins = [
    { id: 'y9001', text: 'giê', onset: onset('gi'), rime: 'l7', tone: 'ngang', reviewed: true },
    { id: 'y9002', text: 'rê', onset: onset('r'), rime: 'l7', tone: 'ngang', image: 'm2', reviewed: true },
    { id: 'y9003', text: 'kê', onset: onset('k'), rime: 'l7', tone: 'ngang', reviewed: true },
  ] as const;
  try {
    setContentSource({ ...original, syllables: [...original.syllables, ...twins] });
    for (const seed of [1, 2, 3]) {
      const target = { kind: 'syllable', id: 'y9003' } as const;
      const listen = buildItem({ type: 'listenPick', target }, seed, 10);
      if (listen.kind !== 'choice') throw new Error('Cần câu nghe chọn');
      expect(listen.options.filter(text => ['dê', 'giê', 'rê'].includes(text))).toHaveLength(1);
      const picture = buildItem({ type: 'pickImage', target: { kind: 'syllable', id: 'y9002' } }, seed, 10);
      if (picture.kind !== 'choice') throw new Error('Cần câu nhìn tranh');
      expect(picture.variant).toBe('pickImage');
      expect(picture.options.filter(text => ['dê', 'giê', 'rê'].includes(text))).toEqual(['rê']);
    }
  } finally {
    setContentSource(original);
  }
});

it('khóa tham chiếu của 4 dạng bài Nhập môn khứ hồi, từ chối khóa hỏng', () => {
  const refs: ExerciseRef[] = [
    { type: 'teach', target: { kind: 'letter', id: 'l2' } },
    { type: 'pickImage', target: { kind: 'syllable', id: 'y1' } },
    { type: 'listenPick', target: { kind: 'rime', id: 'r1' } },
    { type: 'assemble', syllable: 'y1' },
  ];
  expect(refs.map(refKey)).toEqual(['teach:letter:l2', 'pickImage:syllable:y1', 'listenPick:rime:r1', 'assemble:y1']);
  for (const ref of refs) expect(parseRefKey(refKey(ref))).toEqual(ref);
  for (const key of ['teach:bad:l2', 'pickImage:letter:l2', 'listenPick:word:w1', 'teach:letter:', 'assemble:y1:extra']) {
    expect(parseRefKey(key)).toBeNull();
  }
});

it('ghép tiếng luôn có ba mảnh đáp án và xác định theo seed', () => {
  const ref = { type: 'assemble', syllable: 'y1' } as const;
  const item = buildItem(ref, 1);
  expect(item).toMatchObject({ kind: 'assemble', voice: 'north', target: { onset: 'l2', rime: 'l3', tone: 'huyen' } });
  if (item.kind !== 'assemble') throw new Error('Cần bài ghép tiếng');
  expect(item.pieces.onsets).toContain('l2');
  expect(item.pieces.rimes).toContain('l3');
  expect(item.pieces.tones).toContain('huyen');
  expect(buildItem(ref, 1)).toEqual(item);
});

it('tiếng không có âm đầu vẫn có mảnh tương ứng', () => {
  const item = buildItem({ type: 'assemble', syllable: 'y2' }, 1);
  if (item.kind !== 'assemble') throw new Error('Cần bài ghép tiếng');
  expect(item.target.onset).toBeNull();
  expect(item.pieces.onsets).toContain('');
});

it('nhìn tranh có sẵn lời đọc và đổi sang nghe chọn nếu thiếu metadata tranh', async () => {
  const { findMedia } = await import('@vietlearning/content');
  const ref = { type: 'pickImage', target: { kind: 'syllable', id: 'y1' } } as const;
  expect(buildItem(ref, 1)).toMatchObject({ variant: 'pickImage', image: 'm1', speak: 'bò' });
  vi.mocked(findMedia).mockReturnValueOnce(undefined);
  expect(buildItem(ref, 1)).toMatchObject({ variant: 'listenPick', speak: 'bò' });
  expect(isResolvable({ type: 'pickImage', target: { kind: 'syllable', id: 'y2' } })).toBe(false);
});

it('đọc chữ theo âm tên chữ với giọng Bắc; thẻ từ giữ tùy chọn giọng của người học', () => {
  expect(buildItem({ type: 'teach', target: { kind: 'letter', id: 'l2' } }, 1)).toMatchObject({
    sound: findLetter('l2')?.sound, voice: 'north',
  });
  expect(buildItem({ type: 'teach', target: { kind: 'word', id: 'w1' } }, 1)).not.toHaveProperty('voice');
});

it('nghe chọn ưu tiên cùng vần trước và không lặp đáp án', () => {
  const ref = { type: 'listenPick', target: { kind: 'syllable', id: 'y1' } } as const;
  const item = buildItem(ref, 1, 2);
  expect(item).toMatchObject({ variant: 'listenPick', speak: 'bò', voice: 'north' });
  if (item.kind !== 'choice') throw new Error('Cần bài nghe chọn');
  expect(item.options.filter((option) => option !== item.answer)).toEqual(['ò']);
});

it('nghe chữ i/y không bắt phân biệt hai chữ đồng âm; không ảnh hưởng thẻ nhìn', () => {
  for (const [id, answer, twin] of [['l8', 'i', 'y'], ['l9', 'y', 'i']]) {
    const target = { kind: 'letter', id } as const;
    expect(buildItem({ type: 'teach', target }, 1)).toMatchObject({ text: answer });
    for (const size of [2, 3, 4]) {
      for (let seed = 1; seed <= 40; seed++) {
        const question = buildItem({ type: 'listenPick', target }, seed, size);
        if (question.kind !== 'choice') throw new Error('Cần câu nghe chọn');
        expect(question.answer).toBe(answer);
        expect(question.options).not.toContain(twin);
        expect(question.options).toContain(answer);
        expect(new Set(question.options).size).toBe(size);
      }
    }
  }
});
