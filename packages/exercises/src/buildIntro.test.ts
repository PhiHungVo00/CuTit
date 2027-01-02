import { expect, it, vi } from 'vitest';
import { findLetter, findMedia, getContentSource, getCourse, getLetters, getSyllables, introPieceIds, introToneSiblings, isIntroUnit, rimeText, setContentSource, type ExerciseRef } from '@vietlearning/content';
import { learnerStore } from '@vietlearning/state';
import { buildItem, isResolvable, parseRefKey, refKey } from './build';

vi.mock('@vietlearning/content', async (importOriginal) => {
  const content = await importOriginal<typeof import('@vietlearning/content')>();
  return { ...content, findMedia: vi.fn(content.findMedia) };
});

const introUnits = getCourse().units.filter(isIntroUnit);
const introRefs = (unit: (typeof introUnits)[number]) => [
  ...unit.lessons.flatMap(lesson => lesson.exercises), ...unit.testOut,
];

it('kiểm câu chọn theo đúng thứ tự bảy chương Nhập môn', () => {
  expect(introUnits.map(unit => unit.id)).toEqual(['u0a', 'u0b', 'u0c', 'u0d', 'u0e', 'u0f', 'u0g']);
});

const spellingGroups = ['c k q', 'g gh', 'ng ngh'];
const regions = ['north', 'central', 'south'] as const;
const normalizedText = (text: string) => text.normalize('NFC').trim().toLocaleLowerCase('vi');

function introAudioKeys(dialect: typeof regions[number]) {
  const north = dialect === 'north';
  const letters = new Map<string, string>();
  for (const group of ['i y', ...spellingGroups, north ? 'd gi r' : 'd gi r v', 's x', 'ch tr']) {
    for (const letter of group.split(' ')) letters.set(letter, group.split(' ')[0]);
  }
  const letter = (text: string) => letters.get(normalizedText(text)) ?? normalizedText(text);
  const rimeGroups = north
    ? ['iêu yêu ươu', 'iên yên', 'iu ưu']
    : ['iu yêu iêu', 'iên yên', 'in inh', 'ên ênh', 'it ich', 'êt êch', 'im iêm', 'ip iêp',
      'ui uôi', 'ưi ươi', 'um uôm', 'ưm ươm'];
  const rimes = new Map<string, string>();
  for (const group of rimeGroups) {
    const [key, ...spellings] = group.split(' ');
    for (const spelling of spellings) rimes.set(spelling, key);
  }
  const rime = (text: string) => {
    const base = north ? normalizedText(text) : normalizedText(text).replace(/ng$/u, 'n').replace(/c$/u, 't');
    return letter(rimes.get(base) ?? base);
  };
  const syllables = new Map(getSyllables().map(({ text, onset, rime: id, tone }) => [
    normalizedText(text),
    [onset ? letter(findLetter(onset)!.glyph) : '', rime(rimeText(id)!), !north && tone === 'nga' ? 'hoi' : tone].join('/'),
  ]));
  return { letter, rime, syllable: (text: string) => syllables.get(normalizedText(text))! };
}

it.each(regions)('kiểm mọi câu chọn và ghép Nhập môn theo giọng %s với seed 1–10', (dialect) => {
  const store = learnerStore.getState();
  const previous = store.preferences.dialect;
  store.setPreferences({ dialect });
  const loi: string[] = [];
  try {
    const keys = introAudioKeys(dialect);
    const syllables = new Map(getSyllables().map(entry => [entry.id, entry]));
    const entries = introUnits.flatMap(unit => [
      ...unit.lessons.flatMap(lesson => lesson.exercises.map(ref => ({ ref, unitId: unit.id, lessonId: lesson.id }))),
      ...unit.testOut.map(ref => ({ ref, unitId: unit.id, lessonId: undefined })),
    ]);
    for (const { ref, unitId, lessonId } of entries) {
      if (ref.type === 'listenPick' || ref.type === 'pickImage') {
        const kind = ref.target.kind;
        if (kind === 'word') throw new Error('Cần câu chọn chữ, tiếng hoặc vần');
        for (let seed = 1; seed <= 10; seed++) {
          const item = buildItem(ref, seed);
          if (item.kind !== 'choice') throw new Error('Cần câu chọn');
          const label = `${item.key}, seed ${seed}: ${item.options.join(', ')}`;
          if (item.options.length < 3) loi.push(`${label}: cần ít nhất 3 lựa chọn`);
          if (new Set(item.options.map(normalizedText)).size !== item.options.length) loi.push(`${label}: lựa chọn trùng nhau`);
          if (item.options.filter(text => text === item.answer).length !== 1) loi.push(`${label}: đáp án không xuất hiện đúng một lần`);
          const soundKeys = item.options.map(keys[kind]);
          if ((soundKeys as Array<string | undefined>).includes(undefined)) loi.push(`${label}: thiếu khóa âm`);
          if (item.variant === 'listenPick' || !findMedia(item.image!)?.file) {
            if (new Set(soundKeys).size !== item.options.length) loi.push(`${label}: khóa âm trùng nhau`);
          } else if (soundKeys.filter(key => key === keys[kind](item.answer)).length !== 1) {
            loi.push(`${label}: khóa âm đáp án không đúng một lần`);
          }
        }
      } else if (ref.type === 'assemble') {
        const syllable = syllables.get(ref.syllable)!;
        const available = introPieceIds(syllable, lessonId);
        const onset = syllable.onset ?? '';
        const glyph = findLetter(onset)?.glyph;
        const group = spellingGroups.map(group => group.split(' ')).find(group => glyph && group.includes(glyph));
        const twins = available.onsets.filter(id => id !== onset && group?.includes(findLetter(id)!.glyph));
        for (let seed = 1; seed <= 10; seed++) {
          const item = buildItem(ref, seed, undefined, lessonId);
          if (item.kind !== 'assemble') throw new Error('Cần bài ghép tiếng');
          const label = `${lessonId ?? unitId} ${item.key} (${syllable.text}), seed ${seed}`;
          const { onsets, rimes, tones } = item.pieces;
          const early = unitId === 'u0a';
          const onsetCount = early && ref.syllable === 'y4' ? 1 : early && ref.syllable === 'y1' ? 2 : 3;
          const rimeCount = early && ref.syllable === 'y4' ? 1 : early && ref.syllable === 'y1' ? 2 : 3;
          for (const [pieces, answer, count] of [[onsets, onset, onsetCount], [rimes, syllable.rime, rimeCount], [tones, syllable.tone, 3]] as const) {
            if (pieces.length !== count || new Set(pieces).size !== count) loi.push(`${label}: cần ${count} mảnh khác nhau`);
            if (pieces.filter(piece => piece === answer).length !== 1) loi.push(`${label}: mảnh ${answer} không xuất hiện đúng một lần`);
          }
          if (!onsets.every(id => (onset === '' && id === '') || available.onsets.includes(id))) loi.push(`${label}: mảnh âm đầu ngoài danh sách đã học`);
          if (!rimes.every(rime => available.rimes.includes(rime))) loi.push(`${label}: thiếu mảnh vần đã học`);
          if (twins.length && !onsets.some(id => twins.includes(id))) loi.push(`${label}: thiếu mảnh âm đầu đồng âm`);
        }
      }
    }
  } finally {
    store.setPreferences({ dialect: previous });
  }
  expect(loi).toEqual([]);
});

it('ưu tiên tiếng cùng âm đầu và vần, khác thanh, ở câu nghe', () => {
  const siblings = getSyllables().map(({ id }) => ({ id, texts: introToneSiblings(id) }))
    .filter(({ texts }) => texts.length > 0);
  expect(siblings.length).toBeGreaterThan(0);
  for (const { id, texts } of siblings) {
    const item = buildItem({ type: 'listenPick', target: { kind: 'syllable', id } }, 1, 2);
    if (item.kind !== 'choice') throw new Error('Cần câu nghe chọn');
    expect(item.options.some(text => texts.includes(text)), item.key).toBe(true);
  }
});

it.each(introUnits)('câu chọn ở $id đủ ba lựa chọn và không lẫn chữ hoặc tiếng đồng âm khi nghe', (unit) => {
  const loi: string[] = [];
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
        if (item.variant !== 'pickImage') loi.push(`${item.key}: không phải dạng nhìn tranh`);
        if (!findMedia(item.image!)?.file) loi.push(`${item.key}: thiếu metadata tranh`);
        if (item.options.length !== 4) loi.push(`${item.key}: cần đúng 4 lựa chọn`);
      } else if (item.options.length < 3) {
        loi.push(`${item.key}: cần ít nhất 3 lựa chọn`);
      }
      if (new Set(item.options).size !== item.options.length) loi.push(`${item.key}: lựa chọn trùng nhau`);
      if (!item.options.includes(item.answer)) loi.push(`${item.key}: thiếu đáp án`);
      if (item.variant === 'listenPick' || (item.image && !findMedia(item.image)?.file)) {
        if (new Set(item.options.map(key)).size !== item.options.length) loi.push(`${item.key}: khóa âm trùng nhau`);
      } else {
        const same = item.options.filter(option => key(option) === key(item.answer));
        if (same.length !== 1 || same[0] !== item.answer) loi.push(`${item.key}: khóa âm đáp án không đúng một lần`);
      }
    }
  }
  expect(loi).toEqual([]);
});

it.each(['north', 'central', 'south'] as const)('nghe chọn vần không có phương án đồng âm theo giọng %s', (dialect) => {
  const loi: string[] = [];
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
        const label = `${item.key}: ${item.options.join(', ')}`;
        if (new Set(item.options.map(sound)).size !== item.options.length) loi.push(`${label}: có phương án đồng âm`);
      }
    }
  } finally {
    learnerStore.getState().setPreferences({ dialect: previous });
  }
  expect(loi).toEqual([]);
});

it('ghép tiếng Nhập môn có ba mảnh thanh khác nhau và đủ mảnh âm đầu, vần đã học', () => {
  const loi: string[] = [];
  for (const ref of introUnits.flatMap(introRefs)) {
    if (ref.type !== 'assemble') continue;
    const syllable = getSyllables().find(({ id }) => id === ref.syllable)!;
    const available = introPieceIds(syllable);
    for (let seed = 1; seed <= 30; seed++) {
      const item = buildItem(ref, seed);
      if (item.kind !== 'assemble') throw new Error('Cần bài ghép tiếng');
      const { onsets, rimes, tones } = item.pieces;
      const onset = syllable.onset ?? '';
      if (onsets.filter(piece => piece === onset).length !== 1) loi.push(`${item.key}: mảnh âm đầu sai`);
      if (rimes.filter(piece => piece === syllable.rime).length !== 1) loi.push(`${item.key}: mảnh vần sai`);
      if (tones.filter(piece => piece === syllable.tone).length !== 1) loi.push(`${item.key}: mảnh thanh sai`);
      if (new Set(onsets).size !== onsets.length) loi.push(`${item.key}: âm đầu trùng nhau`);
      if (new Set(rimes).size !== rimes.length) loi.push(`${item.key}: vần trùng nhau`);
      if (new Set(tones).size !== tones.length) loi.push(`${item.key}: thanh trùng nhau`);
      if (onsets.length !== Math.min(3, new Set([...available.onsets, onset]).size)) loi.push(`${item.key}: số mảnh âm đầu sai`);
      if (rimes.length !== Math.min(3, new Set(available.rimes).size)) loi.push(`${item.key}: số mảnh vần sai`);
      if (tones.length !== 3) loi.push(`${item.key}: số mảnh thanh sai`);
    }
  }
  expect(loi).toEqual([]);
});

it('ghép tiếng không đưa mảnh nghe giống đáp án theo miền, vẫn giữ cặp chính tả c/k', () => {
  const store = learnerStore.getState();
  const previous = store.preferences.dialect;
  const glyph = (id: string) => findLetter(id)?.glyph ?? '';
  const merged = {
    north: [['ch', 'tr'], ['s', 'x'], ['d', 'gi', 'r']],
    central: [['d', 'gi', 'r'], ['s', 'x'], ['ch', 'tr']],
    south: [['v', 'd', 'gi', 'r'], ['s', 'x'], ['ch', 'tr']],
  } as const;
  const loi: string[] = [];
  try {
    for (const dialect of ['north', 'central', 'south'] as const) {
      store.setPreferences({ dialect });
      for (const ref of introUnits.flatMap(introRefs)) {
        if (ref.type !== 'assemble') continue;
        const { onset, rime, tone } = getSyllables().find(({ id }) => id === ref.syllable)!;
        for (let seed = 1; seed <= 10; seed++) {
          const item = buildItem(ref, seed);
          if (item.kind !== 'assemble') throw new Error('Cần bài ghép tiếng');
          const group = merged[dialect].find((g) => (g as readonly string[]).includes(glyph(onset ?? '')));
          const same = item.pieces.onsets.filter((id) => id !== (onset ?? '') && (group as readonly string[] | undefined)?.includes(glyph(id)));
          if (dialect !== 'north') {
            // Vần cuối n/ng và t/c đọc như nhau ở miền Trung, Nam.
            const sound = (id: string) => (rimeText(id) ?? id).replace(/ng$/, 'n').replace(/c$/, 't');
            const vanGiong = item.pieces.rimes.filter((id) => id !== rime && sound(id) === sound(rime));
            if (vanGiong.length) loi.push(`${dialect} ${item.key}: vần nghe giống ${vanGiong.map(rimeText)}`);
          }
          if (same.length) loi.push(`${dialect} ${item.key}: âm đầu nghe giống ${same.map(glyph)}`);
          if (dialect !== 'north' && (tone === 'hoi' || tone === 'nga') && item.pieces.tones.includes(tone === 'hoi' ? 'nga' : 'hoi')) {
            loi.push(`${dialect} ${item.key}: hỏi/ngã`);
          }
        }
      }
    }
  } finally {
    store.setPreferences({ dialect: previous });
  }
  expect(loi).toEqual([]);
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

it('nghe chọn ưu tiên khác thanh rồi mới tới cùng vần, không lặp đáp án', () => {
  const ref = { type: 'listenPick', target: { kind: 'syllable', id: 'y1' } } as const;
  const item = buildItem(ref, 1, 2);
  expect(item).toMatchObject({ variant: 'listenPick', speak: 'bò', voice: 'north' });
  if (item.kind !== 'choice') throw new Error('Cần bài nghe chọn');
  expect(item.options.filter((option) => option !== item.answer)).toEqual(['bo']);
  const item3 = buildItem(ref, 1, 3);
  if (item3.kind !== 'choice') throw new Error('Cần bài nghe chọn');
  expect(item3.options.filter((option) => option !== item3.answer).sort()).toEqual(['bo', 'ò'].sort());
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
