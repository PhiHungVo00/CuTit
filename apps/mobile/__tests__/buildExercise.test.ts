jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));

import {
  getCourse,
  getDialectEntries,
  getHonorificPairs,
  getLetters,
  getSyllables,
  findLetter,
  findMedia,
  findSyllable,
  findWord,
  introPieceIds,
  introSpellingTwins,
  isIntroUnit,
  rimeText,
  type ExerciseRef,
} from '../src/lesson/contentData';
import {
  buildItem,
  displayPiece,
  isResolvable,
  mistakeRefs,
  nextLessonAfter,
  parseRefKey,
  rng,
  seedOf,
  toneDrill,
  toneName,
  withTeachCards,
} from '../src/lesson/buildExercise';
import { refKey } from '../src/lesson/lessonSession';
import { getCourseUnits } from '../src/shell/courseData';

const DIALECTS = ['north', 'central', 'south'] as const;
const SEEDS = [1, 7, 42] as const;

const allLessonRefs = getCourse().units.flatMap(u =>
  u.lessons.flatMap(l =>
    l.exercises.map(ref => ({ unitId: u.id, lessonId: l.id, ref })),
  ),
);
const allTestOutRefs = getCourse().units.flatMap(u =>
  u.testOut.map(ref => ({ unitId: u.id, lessonId: `testOut:${u.id}`, ref })),
);
const allEntries = [...allLessonRefs, ...allTestOutRefs];

const norm = (s: string) => s.normalize('NFC').trim().toLocaleLowerCase('vi');

describe('contentData vs shell/courseData consistency', () => {
  it('COURSE_UNITS matches COURSE units, lessons, titles, roleplay and questionCount (excluding teach and trace)', () => {
    expect(getCourseUnits().map(u => u.id)).toEqual(getCourse().units.map(u => u.id));
    for (let i = 0; i < getCourse().units.length; i++) {
      const full = getCourse().units[i];
      const shell = getCourseUnits()[i];
      expect(shell.title).toBe(full.title);
      expect(shell.group).toBe(full.group);
      expect(shell.hasTestOut).toBe(full.testOut.length > 0);
      expect(shell.lessons.map(l => l.id)).toEqual(full.lessons.map(l => l.id));
      for (let j = 0; j < full.lessons.length; j++) {
        const fl = full.lessons[j];
        const sl = shell.lessons[j];
        expect(sl.title).toBe(fl.title);
        expect(sl.roleplay).toBe(fl.roleplay);
        expect(sl.questionCount).toBe(
          fl.exercises.filter(r => r.type !== 'teach' && r.type !== 'trace' && r.type !== 'traceLetter').length,
        );
      }
    }
  });
});

describe('buildItem – every lesson & testOut across all 3 dialects', () => {
  it.each(DIALECTS)(
    'builds every lesson and testOut ref in dialect "%s" with unique options containing answer once',
    dialect => {
      const problems: string[] = [];
      for (const { unitId, lessonId, ref } of allEntries) {
        for (const seed of SEEDS) {
          const item = buildItem(
            ref,
            seed,
            4,
            dialect,
            undefined,
            lessonId.startsWith('testOut:') ? undefined : lessonId,
          );
          if (item.key !== refKey(ref)) {
            problems.push(`${dialect} ${unitId}/${lessonId}: key mismatch ${item.key} !== ${refKey(ref)}`);
          }
          if (item.kind === 'choice') {
            const label = `${dialect} ${unitId}/${lessonId} ${item.key} seed=${seed}`;
            const normalized = item.options.map(norm);
            if (new Set(normalized).size !== item.options.length) {
              problems.push(`${label}: duplicate options ${JSON.stringify(item.options)}`);
            }
            if (item.options.filter(o => o === item.answer).length !== 1) {
              problems.push(`${label}: answer ${JSON.stringify(item.answer)} count !== 1 in ${JSON.stringify(item.options)}`);
            }
            const introChoice =
              item.variant === 'listenPick' || item.variant === 'pickImage';
            const min = introChoice ? 1 : 3;
            if (item.options.length < min || item.options.length > 4) {
              problems.push(`${label}: option count ${item.options.length} out of [${min}, 4]`);
            }
          } else if (item.kind === 'story') {
            for (const q of item.questions) {
              if (q.options.filter(o => o === q.answer).length !== 1) {
                problems.push(`${dialect} ${item.key}: story answer missing/dup`);
              }
              if (new Set(q.options.map(norm)).size !== q.options.length) {
                problems.push(`${dialect} ${item.key}: story duplicate options`);
              }
            }
          } else if (item.kind === 'assemble') {
            const early = unitId === 'u0a';
            const syllable = ref.type === 'assemble' ? ref.syllable : undefined;
            const onsetCount =
              early && syllable === 'y4' ? 1 : early && syllable === 'y1' ? 2 : 3;
            const rimeCount =
              early && syllable === 'y4' ? 1 : early && syllable === 'y1' ? 2 : 3;
            if (
              item.onsets.length !== onsetCount ||
              new Set(item.onsets).size !== onsetCount ||
              item.rimes.length !== rimeCount ||
              new Set(item.rimes).size !== rimeCount ||
              item.tones.length !== 3 ||
              new Set(item.tones).size !== 3 ||
              !item.onsets.includes(item.onset ?? '') ||
              !item.rimes.includes(item.rime) ||
              !item.tones.includes(item.tone)
            ) {
              problems.push(`${dialect} ${item.key} seed=${seed}: invalid assemble pieces`);
            }
          }
        }
      }
      expect(problems).toEqual([]);
    },
  );

  it('is deterministic for identical (ref, seed, choices, dialect)', () => {
    for (const { ref } of allEntries.slice(0, 40)) {
      for (const dialect of DIALECTS) {
        expect(buildItem(ref, 13, 4, dialect)).toEqual(
          buildItem(ref, 13, 4, dialect),
        );
      }
    }
    expect(seedOf('u1l1')).toBe(seedOf('u1l1'));
    const r1 = rng(42);
    const r2 = rng(42);
    for (let i = 0; i < 10; i++) {
      const v = r1();
      expect(v).toBe(r2());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('buildItem – per-type contracts & A6/A7 dialect parity with web', () => {
  it('meaning/build/speak/story localize vocabulary per A7 while keeping refKey stable', () => {
    const northWord = buildItem(
      { type: 'meaning', word: 'w32', dir: 'en-vi' },
      3,
      4,
      'north',
    );
    const southWord = buildItem(
      { type: 'meaning', word: 'w32', dir: 'en-vi' },
      3,
      4,
      'south',
    );
    expect(northWord.kind === 'choice' && northWord.answer).toBe('dứa');
    expect(southWord.kind === 'choice' && southWord.answer).toBe('thơm');
    expect(southWord.key).toBe('meaning:w32:en-vi');

    const sp = buildItem({ type: 'speak', sentence: 'cs4' }, 1, 4, 'south');
    expect(sp.kind === 'speak' && sp.text).toBe('Trái thơm này bao nhiêu tiền');

    const b = buildItem({ type: 'build', sentence: 'cs4' }, 1, 4, 'south');
    expect(
      b.kind === 'build' && b.sentence.tokens.map(t => t.text),
    ).toEqual(['Trái', 'thơm', 'này', 'bao nhiêu tiền']);

    const tone = buildItem(
      { type: 'tone', tone: 'nga', word: 'ngã' },
      1,
      4,
      'south',
    );
    expect(tone.kind === 'tone' && tone.word).toBe('ngã');

    const storyNorth = buildItem({ type: 'story', story: 'st2' }, 5, 4, 'north');
    const storySouth = buildItem({ type: 'story', story: 'st2' }, 5, 4, 'south');
    if (storyNorth.kind !== 'story' || storySouth.kind !== 'story') {
      throw new Error('Expected story');
    }
    expect(storyNorth.title).toBe('Đi chợ mua dứa');
    expect(storyNorth.lines[0].text).toBe('Chị ơi, dứa bao nhiêu tiền một quả?');
    expect(storySouth.lines[0].text).toBe(
      'Chị ơi, thơm bao nhiêu tiền một trái?',
    );
    expect(storySouth.questions[0].answer).toBe('thơm');
  });

  it('fill places blank in correct token slot and matches web answer', () => {
    const item = buildItem({ type: 'fill', sentence: 's30', blank: 2 }, 3);
    if (item.kind !== 'choice') throw new Error('Expected choice');
    expect(item.display).toBe('Em cảm ơn ____ nhiều');
    expect(item.answer).toBe('chị');
  });

  it('dialect excludes synonyms of the same object in other regions', () => {
    const entry = getDialectEntries().find(x => x.id === 'd3')!;
    expect(entry.north).toBe('dứa');
    const item = buildItem(
      { type: 'dialect', entry: 'd3', region: 'south' },
      9,
    );
    if (item.kind !== 'choice') throw new Error('Expected choice');
    expect(item.answer).toBe('thơm');
    expect(item.options).not.toContain('dứa');
  });

  it('pronoun never uses "tôi" or valid kinship alternative as distractor', () => {
    const problems: string[] = [];
    for (const pair of getHonorificPairs().map(p => p.id)) {
      for (const seed of [1, 2, 3, 99]) {
        const item = buildItem({ type: 'pronoun', pair }, seed);
        if (item.kind !== 'choice') throw new Error('Expected choice');
        const wrong = item.options.filter(o => o !== item.answer);
        if (wrong.includes('tôi')) {
          problems.push(`${pair} seed=${seed}: contains "tôi"`);
        }
        if (pair === 'h2' && wrong.includes('con')) {
          problems.push(`${pair} seed=${seed}: contains "con"`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('situation avoids conflicting speaker/listener, "tôi", slash labels, and peer/kin swaps', () => {
    const problems: string[] = [];
    for (const id of ['hs1', 'hs2', 'hs3', 'hs4', 'hs5', 'hs6']) {
      for (const seed of [1, 2, 3, 42, 99]) {
        const item = buildItem({ type: 'situation', situation: id }, seed);
        if (item.kind !== 'choice') throw new Error('Expected choice');
        const [sp, li] = item.answer.split(' – ');
        for (const o of item.options.filter(x => x !== item.answer)) {
          const [osp, oli] = o.split(' – ');
          if (osp === sp || oli === li || osp === 'tôi' || /\//.test(o)) {
            problems.push(`${id}: invalid distractor "${o}" for "${item.answer}"`);
          }
          if (item.answer === 'mình – bạn' && o === 'tớ – cậu') {
            problems.push(`${id}: peer swap "${o}"`);
          }
          if (sp === 'cháu' && osp === 'con') {
            problems.push(`${id}: kin swap "${o}"`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('teach card builds syllable breakdown and localizes word targets', () => {
    const syl = buildItem({ type: 'teach', target: { kind: 'syllable', id: 'y1' } }, 1);
    if (syl.kind !== 'teach') throw new Error('Expected teach');
    expect(syl.syllableInfo).toBe('b + o + huyền');

    const wordSouth = buildItem(
      { type: 'teach', target: { kind: 'word', id: 'w32' } },
      1,
      4,
      'south',
    );
    expect(wordSouth.kind === 'teach' && wordSouth.text).toBe('thơm');
    expect(wordSouth.kind === 'teach' && wordSouth.sound).toBe('thơm');
  });

  it('pickImage sets image metadata when available and converts to listenPick when missing', () => {
    const withImg = buildItem(
      { type: 'pickImage', target: { kind: 'syllable', id: 'y1' } },
      1,
    );
    if (withImg.kind !== 'choice') throw new Error('Expected choice');
    expect(withImg.variant).toBe('pickImage');
    expect(findMedia(withImg.image!)?.file).toBeTruthy();
    expect(withImg.prompt).toBe('Hình này là gì?');

    const noImg = buildItem(
      { type: 'pickImage', target: { kind: 'syllable', id: 'y2' } },
      1,
    );
    if (noImg.kind !== 'choice') throw new Error('Expected choice');
    expect(noImg.image).toBeUndefined();
    expect(noImg.variant).toBe('listenPick');
    expect(noImg.prompt).toBe('Nghe và chọn');
  });

  it('throws on unknown refs including missing teach target and unknown tone', () => {
    expect(() =>
      buildItem({ type: 'meaning', word: 'w999', dir: 'vi-en' }, 1),
    ).toThrow();
    expect(() =>
      buildItem({ type: 'listen', word: 'w999' }, 1),
    ).toThrow();
    expect(() =>
      buildItem({ type: 'fill', sentence: 's999', blank: 0 }, 1),
    ).toThrow();
    expect(() => buildItem({ type: 'build', sentence: 's999' }, 1)).toThrow();
    expect(() => buildItem({ type: 'speak', sentence: 's999' }, 1)).toThrow();
    expect(() => buildItem({ type: 'pronoun', pair: 'h999' }, 1)).toThrow();
    expect(() =>
      buildItem({ type: 'dialect', entry: 'd999', region: 'south' }, 1),
    ).toThrow();
    expect(() =>
      buildItem({ type: 'situation', situation: 'hs999' }, 1),
    ).toThrow();
    expect(() => buildItem({ type: 'story', story: 'st999' }, 1)).toThrow();
    expect(() => buildItem({ type: 'assemble', syllable: 'y999' }, 1)).toThrow();
    expect(() =>
      buildItem({ type: 'teach', target: { kind: 'word', id: 'w999' } }, 1),
    ).toThrow();
    expect(() =>
      buildItem(
        { type: 'tone', tone: 'bogus' as 'ngang', word: 'ma' },
        1,
      ),
    ).toThrow();
  });

  it('filters intro listenPick homophones across north, central, and south dialects', () => {
    const northGroups = ['i y', 'c k q', 'g gh', 'ng ngh', 'd gi r', 's x', 'ch tr'];
    const southGroups = ['i y', 'c k q', 'g gh', 'ng ngh', 'd gi r v', 's x', 'ch tr'];
    const mapOf = (groups: string[]) => {
      const m = new Map<string, string>();
      for (const g of groups) {
        const parts = g.split(' ');
        for (const p of parts) m.set(p, parts[0]);
      }
      return m;
    };
    const southLetterMap = mapOf(southGroups);
    const northLetterMap = mapOf(northGroups);
    const commonRimeMap = new Map<string, string>([
      ['yêu', 'iêu'], ['yên', 'iên'],
    ]);
    const northRimeMap = new Map<string, string>([
      ['ưu', 'iu'], ['ươu', 'iêu'],
    ]);
    const southRimeMap = new Map<string, string>([
      ['inh', 'in'], ['ênh', 'ên'], ['ich', 'it'], ['êch', 'êt'],
      ['iêm', 'im'], ['iêp', 'ip'], ['iêu', 'iu'], ['uôi', 'ui'],
      ['ươi', 'ưi'], ['uôm', 'um'], ['ươm', 'ưm'],
    ]);
    const letterKey = (dialect: 'north' | 'central' | 'south') => (t: string) =>
      (dialect === 'north' ? northLetterMap : southLetterMap).get(norm(t)) ?? norm(t);
    const rimeKey = (dialect: 'north' | 'central' | 'south') => (t: string) => {
      const base = commonRimeMap.get(norm(t)) ?? norm(t);
      if (dialect === 'north') return letterKey(dialect)(northRimeMap.get(base) ?? base);
      const adjusted = base.replace(/ng$/u, 'n').replace(/c$/u, 't');
      return letterKey(dialect)(southRimeMap.get(adjusted) ?? adjusted);
    };
    const sylKey = (dialect: 'north' | 'central' | 'south') => {
      const map = new Map(
        getSyllables().map(s => [
          norm(s.text),
          [
            s.onset ? letterKey(dialect)(findLetter(s.onset)?.glyph ?? s.onset) : '',
            rimeKey(dialect)(rimeText(s.rime) ?? s.rime),
            dialect !== 'north' && s.tone === 'nga' ? 'hoi' : s.tone,
          ].join(':'),
        ]),
      );
      return (t: string) => map.get(norm(t)) ?? norm(t);
    };

    const collisions: string[] = [];
    const introUnits = getCourse().units.filter(isIntroUnit);
    for (const dialect of DIALECTS) {
      for (const u of introUnits) {
        const refs = [...u.lessons.flatMap(l => l.exercises), ...u.testOut];
        for (const ref of refs) {
          if (ref.type !== 'listenPick') continue;
          const keyFn =
            ref.target.kind === 'letter'
              ? letterKey(dialect)
              : ref.target.kind === 'rime'
                ? rimeKey(dialect)
                : sylKey(dialect);
          for (let seed = 1; seed <= 10; seed++) {
            const item = buildItem(ref, seed, 4, dialect);
            if (item.kind !== 'choice') continue;
            const ks = item.options.map(keyFn);
            if (new Set(ks).size !== ks.length) {
              collisions.push(`${dialect} ${item.key} seed=${seed}: ${item.options.join(', ')}`);
            }
          }
        }
      }
    }
    expect(collisions).toEqual([]);
  });

  it('assemble restricts pieces to learned introPieceIds and prioritizes spelling twins', () => {
    const problems: string[] = [];
    for (const { ref } of allEntries) {
      if (ref.type !== 'assemble') continue;
      const syl = findSyllable(ref.syllable)!;
      const allowed = introPieceIds(syl);
      const allowedOnsets = new Set(['', ...allowed.onsets]);
      const allowedRimes = new Set(allowed.rimes);
      const twins = syl.onset ? introSpellingTwins(syl.onset) : [];
      const learnedTwins = twins.filter(t => allowedOnsets.has(t));
      for (const seed of SEEDS) {
        const item = buildItem(ref, seed, 4, 'north');
        if (item.kind !== 'assemble') continue;
        for (const o of item.onsets) {
          if (!allowedOnsets.has(o)) {
            problems.push(`${item.key} seed=${seed}: unexpected onset ${o}`);
          }
        }
        for (const rm of item.rimes) {
          if (!allowedRimes.has(rm)) {
            problems.push(`${item.key} seed=${seed}: unexpected rime ${rm}`);
          }
        }
        if (
          learnedTwins.length > 0 &&
          !item.onsets.some(o => learnedTwins.includes(o))
        ) {
          problems.push(`${item.key} seed=${seed}: missing spelling twin`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('localizes word options in pickImage/listenPick before deduplicating', () => {
    const expectedAnswer = { north: 'dứa', central: 'thơm', south: 'thơm' } as const;
    for (const dialect of DIALECTS) {
      const ref: ExerciseRef = { type: 'pickImage', target: { kind: 'word', id: 'w32' } };
      const item = buildItem(ref, 7, 4, dialect);
      if (item.kind !== 'choice') throw new Error('Expected choice');
      expect(item.variant).toBe('listenPick');
      expect(item.answer).toBe(expectedAnswer[dialect]);
      expect(item.speak).toBe(expectedAnswer[dialect]);
      expect(item.options).toHaveLength(4);
      expect(new Set(item.options.map(norm)).size).toBe(4);
    }
  });

  it('letters list contains i and y and buildItem keeps them separate on north listenPick', () => {
    const iLetter = getLetters().find(l => l.glyph === 'i')!;
    const yLetter = getLetters().find(l => l.glyph === 'y')!;
    for (const [id, answer, twin] of [
      [iLetter.id, 'i', 'y'],
      [yLetter.id, 'y', 'i'],
    ] as const) {
      for (let seed = 1; seed <= 20; seed++) {
        const q = buildItem(
          { type: 'listenPick', target: { kind: 'letter', id } },
          seed,
          4,
          'north',
        );
        if (q.kind !== 'choice') throw new Error('Expected choice');
        expect(q.answer).toBe(answer);
        expect(q.options).not.toContain(twin);
      }
    }
  });
});

describe('refKey, parseRefKey, helpers', () => {
  it('round-trips every course refKey uniquely and rejects malformed keys', () => {
    const seen = new Map<string, string>();
    for (const { ref } of allEntries) {
      const k = refKey(ref);
      const prev = seen.get(k);
      if (prev) expect(prev).toBe(JSON.stringify(ref));
      seen.set(k, JSON.stringify(ref));
      expect(parseRefKey(k)).toEqual(ref);
    }
    for (const bad of [
      'unknown:x',
      'meaning:w1:bad',
      'fill:s1:abc',
      'dialect:d3:north',
      'teach:bad:l2',
      'pickImage:letter:l2',
      'listenPick:word:w1',
      'teach:letter:',
      'assemble:y1:extra',
    ]) {
      expect(parseRefKey(bad)).toBeNull();
    }
  });

  it('withTeachCards inserts word teach card once before first use and leaves intro untouched', () => {
    const u1l1 = getCourse().units.find(u => u.id === 'u1')!.lessons[0];
    const refs = withTeachCards(u1l1);
    const firstW1 = refs.findIndex(r => r.type === 'meaning' && r.word === 'w1');
    expect(refs[firstW1 - 1]).toEqual({
      type: 'teach',
      target: { kind: 'word', id: 'w1' },
    });

    const allWithTeach = getCourse().units.flatMap(u =>
      u.lessons.flatMap(l => withTeachCards(l)),
    );
    expect(
      allWithTeach.filter(
        r => r.type === 'teach' && r.target.kind === 'word' && r.target.id === 'w1',
      ),
    ).toHaveLength(1);

    const u0al1 = getCourse().units[0].lessons[0];
    expect(withTeachCards(u0al1)).toBe(u0al1.exercises);
  });

  it('mistakeRefs orders newest first, deduplicates, drops invalid/unresolvable keys and honors limit', () => {
    const refs = mistakeRefs([
      { key: 'meaning:w1:vi-en', at: '1' },
      { key: 'rac', at: '2' },
      { key: 'meaning:w999:vi-en', at: '3' },
      { key: 'build:s9', at: '4' },
      { key: 'meaning:w1:vi-en', at: '5' },
    ]);
    expect(refs).toEqual([
      { type: 'meaning', word: 'w1', dir: 'vi-en' },
      { type: 'build', sentence: 's9' },
    ]);

    const many = Array.from({ length: 15 }, (_, i) => ({
      key: `meaning:w${i + 1}:vi-en`,
      at: String(i),
    })).filter(m => Boolean(findWord(m.key.split(':')[1])));
    expect(mistakeRefs(many, 4)).toHaveLength(4);
    expect(mistakeRefs(many, 4)[0]).toEqual({
      type: 'meaning',
      word: many[many.length - 1].key.split(':')[1],
      dir: 'vi-en',
    });
  });

  it('toneDrill returns 3 exercises for requested tone', () => {
    const refs = toneDrill('hoi');
    expect(refs).toHaveLength(3);
    expect(refs.every(r => r.type === 'tone' && r.tone === 'hoi')).toBe(true);
    expect(toneName('hoi')).toBe('thanh hỏi');
  });

  it('displayPiece, isResolvable, nextLessonAfter behave as expected', () => {
    expect(displayPiece('onset', '')).toBe('∅');
    expect(displayPiece('onset', 'l2')).toBe('b');
    expect(displayPiece('rime', 'l3')).toBe('o');

    expect(isResolvable({ type: 'meaning', word: 'w1', dir: 'vi-en' })).toBe(true);
    expect(isResolvable({ type: 'meaning', word: 'w999', dir: 'vi-en' })).toBe(false);
    // Matches web: pickImage without image metadata is not resolvable
    expect(
      isResolvable({ type: 'pickImage', target: { kind: 'syllable', id: 'y2' } }),
    ).toBe(false);

    const first = nextLessonAfter({});
    expect(first?.id).toBe(getCourse().units[0].lessons[0].id);
    const allDone: Record<string, true> = {};
    for (const u of getCourse().units) {
      for (const l of u.lessons) allDone[l.id] = true;
    }
    expect(nextLessonAfter(allDone)).toBeUndefined();
  });

  it('bỏ Nhập môn và unit đã thi vượt khi tìm bài tiếp theo', () => {
    const [firstTopic, secondTopic] = getCourse().units.filter(unit => !unit.group);
    expect(nextLessonAfter({}, {}, true)?.id).toBe(firstTopic.lessons[0].id);
    expect(nextLessonAfter({}, { [firstTopic.id]: '2027-01-01' })?.id).toBe(secondTopic.lessons[0].id);
    expect(nextLessonAfter({ [firstTopic.lessons[0].id]: true })?.id).toBe(firstTopic.lessons[1].id);
  });
});
