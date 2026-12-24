import { expect, it, vi } from 'vitest';
import { findLetter, findMedia, getContentSource, getCourse, getLetters, getSyllables, setContentSource, type ExerciseRef } from '@vietlearning/content';
import { learnerStore } from '@vietlearning/state';
import { buildItem, isResolvable, parseRefKey, refKey } from './build';

vi.mock('@vietlearning/content', async (importOriginal) => {
  const content = await importOriginal<typeof import('@vietlearning/content')>();
  return { ...content, findMedia: vi.fn(content.findMedia) };
});

it('câu chọn ở hai chương Nhập môn có ít nhất ba lựa chọn và không lẫn chữ hoặc tiếng đồng âm khi nghe', () => {
  const groups = ['i y', 'c k q', 'g gh', 'ng ngh', 'd gi r', 's x', 'ch tr'].map(group => group.split(' '));
  const soundKey = (glyph: string) => groups.find(group => group.includes(glyph))?.[0] ?? glyph;
  const glyph = (id: string) => getLetters().find(letter => letter.id === id)?.glyph ?? id;
  const syllableKey = (text: string) => {
    const entry = getSyllables().find(syllable => syllable.text === text)!;
    return [entry.onset && soundKey(glyph(entry.onset)), soundKey(glyph(entry.rime)), entry.tone].join('/');
  };
  const units = getCourse().units.filter(unit => unit.group === 'intro');
  expect(units.map(unit => unit.id)).toEqual(['u0a', 'u0c']);
  for (const unit of units) {
    for (const ref of [...unit.lessons.flatMap(lesson => lesson.exercises), ...unit.testOut]) {
      if (ref.type !== 'listenPick' && ref.type !== 'pickImage') continue;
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
        const key = ref.target.kind === 'letter' ? soundKey : syllableKey;
        if (item.variant === 'listenPick' || (item.image && !findMedia(item.image)?.file)) {
          expect(new Set(item.options.map(key)).size, item.key).toBe(item.options.length);
        } else {
          expect(item.options.filter(option => key(option) === key(item.answer)), item.key).toEqual([item.answer]);
        }
      }
    }
  }
});

it('lọc tiếng đồng âm trong nhóm cùng vần, kể cả khi hai tiếng đều là nhiễu', () => {
  const original = getContentSource();
  const onset = (glyph: string) => original.letters.find(letter => letter.glyph === glyph)!.id;
  const twins = [
    { id: 'y30', text: 'giê', onset: onset('gi'), rime: 'l7', tone: 'ngang', reviewed: true },
    { id: 'y31', text: 'rê', onset: onset('r'), rime: 'l7', tone: 'ngang', image: 'm2', reviewed: true },
    { id: 'y32', text: 'kê', onset: onset('k'), rime: 'l7', tone: 'ngang', reviewed: true },
  ] as const;
  try {
    setContentSource({ ...original, syllables: [...original.syllables, ...twins] });
    for (const seed of [1, 2, 3]) {
      const target = { kind: 'syllable', id: 'y32' } as const;
      const listen = buildItem({ type: 'listenPick', target }, seed, 10);
      if (listen.kind !== 'choice') throw new Error('Cần câu nghe chọn');
      expect(listen.options.filter(text => ['dê', 'giê', 'rê'].includes(text))).toHaveLength(1);
      const picture = buildItem({ type: 'pickImage', target: { kind: 'syllable', id: 'y31' } }, seed, 10);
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

it('đọc chữ theo âm tên chữ; thẻ từ dùng giọng mặc định của người học', () => {
  expect(buildItem({ type: 'teach', target: { kind: 'letter', id: 'l2' } }, 1)).toMatchObject({
    sound: findLetter('l2')?.sound, voice: 'north',
  });
  expect(buildItem({ type: 'teach', target: { kind: 'word', id: 'w1' } }, 1)).not.toHaveProperty('voice');
});

it.each(['central', 'south'] as const)('các dạng bài Nhập môn dựng âm theo miền %s', (dialect) => {
  const store = learnerStore.getState();
  const previous = store.preferences.dialect;
  store.setPreferences({ dialect });
  try {
    const refs: ExerciseRef[] = [
      { type: 'teach', target: { kind: 'letter', id: 'l2' } },
      { type: 'listenPick', target: { kind: 'syllable', id: 'y1' } },
      { type: 'pickImage', target: { kind: 'syllable', id: 'y1' } },
      { type: 'assemble', syllable: 'y1' },
    ];
    for (const ref of refs) expect(buildItem(ref, 1)).toMatchObject({ voice: dialect });
  } finally {
    store.setPreferences({ dialect: previous });
  }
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

it.each(['central', 'south'] as const)('nghe chọn theo miền %s không có hai phương án cùng khóa âm', (dialect) => {
  const store = learnerStore.getState();
  const previous = store.preferences.dialect;
  store.setPreferences({ dialect });
  try {
    const syllables = getSyllables();
    const byText = new Map(syllables.map(syllable => [syllable.text.normalize('NFC'), syllable]));
    const glyph = (id: string) => getLetters().find(letter => letter.id === id)?.glyph ?? id;
    const soundKey = (syllable: (typeof syllables)[number]) => {
      const rawOnset = syllable.onset == null ? '' : glyph(syllable.onset).normalize('NFC');
      const onset = ['v', 'gi', 'r'].includes(rawOnset) ? 'd' : rawOnset;
      const baseRime = glyph(syllable.rime)
        .normalize('NFD')
        .replace(/[\u0300\u0301\u0303\u0309\u0323]/g, '')
        .normalize('NFC');
      const rime = baseRime.endsWith('ng')
        ? `${baseRime.slice(0, -2)}n`
        : baseRime.endsWith('c')
          ? `${baseRime.slice(0, -1)}t`
          : baseRime;
      const tone = syllable.tone === 'nga' ? 'hoi' : syllable.tone;
      return [onset, rime, tone].join(':');
    };
    for (const syllable of syllables) {
      for (let seed = 1; seed <= 3; seed++) {
        const item = buildItem({ type: 'listenPick', target: { kind: 'syllable', id: syllable.id } }, seed);
        if (item.kind !== 'choice') continue;
        const keys = item.options.map(option => {
          const entry = byText.get(option.normalize('NFC'));
          if (!entry) throw new Error(`Không tìm thấy tiếng ${option}`);
          return soundKey(entry);
        });
        expect(new Set(keys).size, item.key).toBe(item.options.length);
      }
    }
  } finally {
    store.setPreferences({ dialect: previous });
  }
});
