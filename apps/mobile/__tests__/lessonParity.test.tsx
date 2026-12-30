let mockUiLanguage: 'vi' | 'en' = 'vi';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}));

const mockPlaySample = jest.fn(async (..._args: unknown[]) => undefined);
const mockStopSample = jest.fn();
jest.mock('../src/audio/playSample', () => ({
  playSample: (...args: unknown[]) => mockPlaySample(...args),
  stopSample: () => mockStopSample(),
  getSpeechPreferences: async () => ({ dialect: 'north' as const, rate: 1 }),
}));

jest.mock('../src/auth/session', () => ({
  session: {
    info: async () => ({ userId: 'u-1', kind: 'guest' as const }),
    getToken: async () => 'token-123',
    getUserToken: async () => 'token-123',
  },
}));

jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({
    uiLanguage: mockUiLanguage,
    listening: true,
    speaking: true,
    haptics: false,
  }),
  getDeviceSettings: () => ({ uiLanguage: mockUiLanguage }),
  updateDeviceSettings: async (patch: { uiLanguage?: 'vi' | 'en' }) => {
    if (patch.uiLanguage) mockUiLanguage = patch.uiLanguage;
  },
  useDeviceSettingsReady: () => true,
  useReduceMotion: () => true,
}));

import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { setUiLanguage } from '../src/i18n';
import {
  getCourse,
  getLetters,
  findLetter,
  findSyllable,
  lessonSupported,
  rimeText,
} from '../src/lesson/contentData';
import {
  buildItem,
  type ExerciseItem,
} from '../src/lesson/buildExercise';
import {
  AssembleExerciseView,
  StoryExerciseView,
  gradeStory,
} from '../src/lesson/ExerciseViews';
import {
  answerSession,
  currentEntry,
  startSession,
  summarizeSession,
} from '../src/lesson/lessonSession';
import { lessonXp } from '../src/lesson/learningStore';
import { composeSyllable } from '../src/lesson/composeSyllable';
import { ToneGlyph } from '../src/lesson/ToneGlyph';
import { theme } from '../src/theme';
import { toneName, displayPiece } from '../src/lesson/buildExercise';
import { holdKindOf, isListening } from '../src/lesson/SessionRunner';

let mounted: ReactTestRenderer.ReactTestRenderer[] = [];

beforeEach(async () => {
  mockUiLanguage = 'vi';
  await setUiLanguage('vi');
  mounted = [];
  jest.clearAllMocks();
});

afterEach(() => {
  for (const tree of mounted) {
    act(() => tree.unmount());
  }
  mounted = [];
});

function render(node: React.ReactElement) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(node);
  });
  mounted.push(tree);
  return tree;
}

function allTexts(tree: ReactTestRenderer.ReactTestRenderer): string[] {
  return tree.root
    .findAllByType('Text' as never)
    .flatMap(n =>
      Array.isArray(n.props.children)
        ? n.props.children.map(String)
        : [String(n.props.children)],
    );
}

const DICTATION_IDS = ['u0dl14', 'u0el16', 'u0fl13', 'u0gl8'] as const;

describe('dictation lessons & homophone filtering', () => {
  it('includes dictation lessons u0dl14, u0el16, u0fl13, u0gl8 and supports them', () => {
    for (const id of DICTATION_IDS) {
      const unit = getCourse().units.find(u => u.lessons.some(l => l.id === id));
      const lesson = unit?.lessons.find(l => l.id === id);
      expect(lesson).toBeDefined();
      expect(lesson?.title).toBe('Chính tả');
      expect(lesson?.titleEn).toBe('Dictation');
      expect(lesson?.exercises.length).toBe(6);
      expect(lesson?.exercises.every(e => e.type === 'assemble')).toBe(true);
      expect(lessonSupported(id)).toBe(true);
    }
  });

  it('filters sound-alike rime/onset/tone distractors across dialects in dictation lessons', () => {
    const northGroups = [['ch', 'tr'], ['s', 'x'], ['d', 'gi', 'r']];
    const southGroups = [['v', 'd', 'gi', 'r'], ['s', 'x'], ['ch', 'tr']];
    const centralSouthRimes: Record<string, string> = {
      inh: 'in', ênh: 'ên', ich: 'it', êch: 'êt',
      iêm: 'im', iêp: 'ip', iêu: 'iu', uôi: 'ui',
      ươi: 'ưi', uôm: 'um', ươm: 'ưm',
    };
    const rimeKey = (id: string, dialect: 'north' | 'central' | 'south') => {
      const t = (rimeText(id) ?? id).normalize('NFC').toLowerCase();
      if (dialect === 'north') return t;
      const adj = t.replace(/ng$/, 'n').replace(/c$/, 't');
      return centralSouthRimes[adj] ?? adj;
    };
    for (const id of DICTATION_IDS) {
      const lesson = getCourse().units
        .flatMap(u => u.lessons)
        .find(l => l.id === id)!;
      for (const dialect of ['north', 'central', 'south'] as const) {
        const groups = dialect === 'north' ? northGroups : southGroups;
        for (const ref of lesson.exercises) {
          for (let seed = 1; seed <= 8; seed++) {
            const item = buildItem(ref, seed, 4, dialect);
            if (item.kind !== 'assemble') throw new Error('Expected assemble');
            const onsetGlyph = findLetter(item.onset ?? '')?.glyph ?? '';
            const grp = groups.find(g => g.includes(onsetGlyph));
            for (const o of item.onsets) {
              if (o !== (item.onset ?? '') && grp) {
                expect(grp).not.toContain(findLetter(o)?.glyph ?? '');
              }
            }
            for (const r of item.rimes) {
              if (r !== item.rime) {
                expect(rimeKey(r, dialect)).not.toBe(
                  rimeKey(item.rime, dialect),
                );
              }
            }
            if (
              dialect !== 'north' &&
              (item.tone === 'hoi' || item.tone === 'nga')
            ) {
              expect(item.tones).not.toContain(
                item.tone === 'hoi' ? 'nga' : 'hoi',
              );
            }
          }
        }
      }
    }
  });
});

describe('isListening and holdKindOf', () => {
  const assembleBase: Extract<ExerciseItem, { kind: 'assemble' }> = {
    kind: 'assemble',
    key: 'assemble:y1',
    prompt: 'Ghép thành tiếng',
    text: 'bò',
    onset: 'l2',
    rime: 'l3',
    tone: 'huyen',
    onsets: ['', 'l2'],
    rimes: ['l3'],
    tones: ['huyen'],
  };

  it('classifies every assemble item (with or without image) as listening', () => {
    expect(isListening(assembleBase)).toBe(true);
    expect(holdKindOf(assembleBase)).toBe('listen');
    expect(isListening({ ...assembleBase, image: '' })).toBe(true);
    expect(holdKindOf({ ...assembleBase, image: '' })).toBe('listen');
    expect(isListening({ ...assembleBase, image: 'img-bo' })).toBe(true);
    expect(holdKindOf({ ...assembleBase, image: 'img-bo' })).toBe('listen');
  });

  it('preserves classification for story, choice, speak, and tone', () => {
    const story: ExerciseItem = {
      kind: 'story',
      key: 'story:st1',
      prompt: 'Nghe truyện',
      title: 'T',
      titleEn: 'T',
      lines: [],
      questions: [],
    };
    expect(isListening(story)).toBe(true);
    expect(holdKindOf(story)).toBe('listen');
    expect(
      holdKindOf({
        kind: 'choice',
        key: 'choice:listen',
        variant: 'listen',
        prompt: 'Đề',
        options: ['a'],
        answer: 'a',
        explanation: '',
      }),
    ).toBe('listen');
    expect(
      holdKindOf({
        kind: 'choice',
        key: 'choice:listenPick',
        variant: 'listenPick',
        prompt: 'Đề',
        options: ['a'],
        answer: 'a',
        explanation: '',
      }),
    ).toBe('listen');
    expect(
      holdKindOf({
        kind: 'choice',
        key: 'choice:meaning',
        variant: 'meaning',
        prompt: 'Đề',
        options: ['a'],
        answer: 'a',
        explanation: '',
      }),
    ).toBeNull();
    expect(
      holdKindOf({
        kind: 'speak',
        key: 'speak:s1',
        prompt: 'Đọc',
        text: 'a',
        translation: 'a',
      }),
    ).toBe('speak');
    expect(
      holdKindOf({
        kind: 'tone',
        key: 'tone:ngang:ba',
        prompt: 'Thanh',
        tone: 'ngang',
        word: 'ba',
      }),
    ).toBe('speak');
  });
});

describe('AssembleExerciseView', () => {
  const cLetter = getLetters().find(l => l.glyph === 'c')!;
  const kLetter = getLetters().find(l => l.glyph === 'k')!;
  const cSyllable = findSyllable('y43') ?? {
    id: 'y43',
    onset: cLetter.id,
    rime: 'l1',
    tone: 'ngang' as const,
    text: 'ca',
  };
  const baseAssemble: Extract<ExerciseItem, { kind: 'assemble' }> = {
    kind: 'assemble',
    key: `assemble:${cSyllable.id}`,
    prompt: 'Ghép thành tiếng',
    text: cSyllable.text,
    image: 'img-sample',
    onset: cSyllable.onset,
    rime: cSyllable.rime,
    tone: cSyllable.tone,
    onsets: ['', cSyllable.onset ?? cLetter.id, kLetter.id].filter(
      (v, i, a) => a.indexOf(v) === i,
    ),
    rimes: [cSyllable.rime],
    tones: [cSyllable.tone],
  };

  it('hides answer text before checking, plays sample, supports cantListen, and hides skip after check', () => {
    const onDone = jest.fn();
    const onSkip = jest.fn();
    const tree = render(
      <AssembleExerciseView
        item={baseAssemble}
        retryAtEnd
        onDone={onDone}
        onSkip={onSkip}
      />,
    );
    expect(allTexts(tree)).not.toContain(baseAssemble.text);

    const playBtn = tree.root.findByProps({ accessibilityLabel: 'Nghe mẫu' });
    act(() => playBtn.props.onPress());
    expect(mockPlaySample).toHaveBeenCalledWith(baseAssemble.text, {
      pack: undefined,
      onUnavailable: expect.any(Function),
    });

    const skipBtn = tree.root.findByProps({
      accessibilityLabel: '🔇 Không nghe được lúc này',
    });
    act(() => skipBtn.props.onPress());
    expect(onSkip).toHaveBeenCalledTimes(1);

    // Pick wrong onset (k vs expected), then rime and tone
    const radios = tree.root.findAllByProps({ accessibilityRole: 'radio' });
    const pick = (label: string) => {
      const target = radios.find(node => {
        const texts = node.findAllByType('Text' as never);
        return (
          node.props.accessibilityLabel === label ||
          texts.some(t => t.props.children === label)
        );
      });
      if (!target) throw new Error(`Missing radio ${label}`);
      act(() => target.props.onPress());
    };
    const onsetLabel = findLetter(baseAssemble.onset ?? '')?.glyph ?? '';
    pick(onsetLabel === 'c' ? 'k' : 'Không có âm đầu');
    pick(rimeText(baseAssemble.rime) ?? baseAssemble.rime);
    const toneLabels: Record<string, string> = {
      ngang: 'thanh ngang',
      huyen: 'thanh huyền',
      sac: 'thanh sắc',
      hoi: 'thanh hỏi',
      nga: 'thanh ngã',
      nang: 'thanh nặng',
    };
    pick(toneLabels[baseAssemble.tone]);

    const checkBtn = tree.root.findByProps({ accessibilityLabel: 'Kiểm tra' });
    act(() => checkBtn.props.onPress());
    expect(
      tree.root.findAllByProps({
        accessibilityLabel: '🔇 Không nghe được lúc này',
      }),
    ).toHaveLength(0);
    expect(allTexts(tree).join(' ')).toContain(baseAssemble.text);
    expect(allTexts(tree).join(' ')).toContain(
      'Bạn sẽ làm lại câu này ở cuối bài.',
    );

    const nextBtn = tree.root.findByProps({ testID: 'lesson-next' });
    act(() => nextBtn.props.onPress());
    expect(onDone).toHaveBeenCalledWith({
      key: baseAssemble.key,
      correct: false,
      skipped: false,
      quality: 1,
      answer: baseAssemble.text,
    });
  });

  it('renders the real dictation options in three radio groups, previews only selections, and grades after Check', () => {
    const lesson = getCourse().units.flatMap(unit => unit.lessons).find(l => l.id === 'u0dl14')!;
    const item = buildItem(lesson.exercises[0]!, 17, 4, 'north');
    if (item.kind !== 'assemble') throw new Error('Expected a dictation exercise');
    expect([item.onsets.length, item.rimes.length, item.tones.length]).toEqual([3, 3, 3]);
    const onDone = jest.fn();
    const onSkip = jest.fn();
    const tree = render(<AssembleExerciseView item={item} pack="u0d" onDone={onDone} onSkip={onSkip} />);
    const pressable = (id: string) => {
      const node = tree.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];
      if (!node) throw new Error(`Missing pressable ${id}`);
      return node;
    };
    const radio = (id: string) => {
      const node = tree.root.findAll(n => n.props.testID === id && n.props.accessibilityRole === 'radio' && typeof n.props.onPress === 'function')[0];
      if (!node) throw new Error(`Missing radio ${id}`);
      return node;
    };
    const preview = () => tree.root.findAll(n => n.props.testID === 'assemble-preview' && typeof n.props.children === 'string')[0]!.props.children;
    const pick = (id: string) => act(() => radio(id).props.onPress());
    const check = () => tree.root.findAll(n => n.props.testID === 'assemble-check' && n.props.accessibilityRole === 'button' && typeof n.props.onPress === 'function')[0]!;
    expect(preview()).toBe('—');
    expect(check().props.accessibilityState.disabled).toBe(true);
    expect(allTexts(tree)).toEqual(expect.arrayContaining(['Chữ', 'Dấu thanh']));
    for (const tone of item.tones) {
      const option = radio(`assemble-tone-${tone}`);
      expect(option.props.accessibilityLabel).toBe(toneName(tone, 'vi'));
      expect(option.findByType(ToneGlyph).props).toMatchObject({
        tone, width: 26, height: 32, color: theme.colors.badgeEarnedInk,
      });
    }

    // Tone first: show the approved vector glyph, not the answer. Rime second: compose it with the tone.
    pick(`assemble-tone-${item.tone}`);
    const toneIcon = (id: string) => tree.root.findAllByType(ToneGlyph).find(node => node.props.testID === id)!;
    expect(toneIcon('assemble-preview-tone').props).toMatchObject({
      tone: item.tone, width: 48, height: 58, color: theme.colors.badgeEarnedInk,
    });
    expect(toneIcon('assemble-formula-tone').props).toMatchObject({ tone: item.tone, width: 19 });
    expect(radio(`assemble-tone-${item.tone}`).findByType(ToneGlyph).props.color).toBe(theme.colors.accentText);
    expect(tree.root.findAll(n => n.props.testID === 'assemble-preview' &&
      n.props.accessibilityLabel === `Mảnh đã chọn: ${toneName(item.tone, 'vi')}`).length).toBeGreaterThan(0);
    expect(allTexts(tree)).not.toContain(item.text);
    pick(`assemble-rime-${item.rime}`);
    expect(preview()).toBe(composeSyllable(undefined, displayPiece('rime', item.rime), item.tone));
    expect(tree.root.findAllByType(ToneGlyph).some(node => node.props.testID === 'assemble-preview-tone')).toBe(false);
    expect(toneIcon('assemble-formula-tone').props.tone).toBe(item.tone);
    expect(check().props.accessibilityState.disabled).toBe(true);
    expect(onDone).not.toHaveBeenCalled();
    // Change the onset choice. Only the currently selected key remains checked.
    const otherOnset = item.onsets.find(id => id !== (item.onset ?? ''))!;
    const otherKey = `assemble-onset-${otherOnset || 'empty'}`;
    const rightKey = `assemble-onset-${item.onset || 'empty'}`;
    pick(otherKey);
    expect(radio(otherKey).props.accessibilityState.checked).toBe(true);
    expect(preview()).toBe(composeSyllable(otherOnset ? displayPiece('onset', otherOnset) : '', displayPiece('rime', item.rime), item.tone));
    pick(rightKey);
    expect(radio(otherKey).props.accessibilityState.checked).toBe(false);
    expect(radio(rightKey).props.accessibilityState.checked).toBe(true);
    expect(preview()).toBe(item.text.normalize('NFC'));
    expect(check().props.accessibilityState.disabled).toBe(false);
    expect(onDone).not.toHaveBeenCalled();
    act(() => check().props.onPress());
    expect(radio(rightKey).props.accessibilityState.disabled).toBe(true);
    expect(tree.root.findAllByProps({testID: 'assemble-skip'})).toHaveLength(0);
    act(() => pressable('lesson-next').props.onPress());
    expect(onDone).toHaveBeenCalledWith({ key: item.key, correct: true, skipped: false, quality: 5, answer: item.text });
    expect(onSkip).not.toHaveBeenCalled();
  });

  it('switches all six tone glyphs, keeping a single checked radio and matching formula and accessible preview', () => {
    const tones = ['ngang', 'huyen', 'sac', 'hoi', 'nga', 'nang'] as const;
    const onDone = jest.fn();
    const tree = render(<AssembleExerciseView item={{ ...baseAssemble, tones: [...tones] }} onDone={onDone} />);
    const radio = (tone: typeof tones[number]) => tree.root.findAll(n =>
      n.props.testID === `assemble-tone-${tone}` && n.props.accessibilityRole === 'radio' && typeof n.props.onPress === 'function',
    )[0]!;
    const glyph = (id: string) => tree.root.findAllByType(ToneGlyph).find(n => n.props.testID === id)!;
    for (const tone of tones) {
      expect(radio(tone).props.accessibilityLabel).toBe(toneName(tone, 'vi'));
      act(() => radio(tone).props.onPress());
      for (const other of tones) {
        expect(radio(other).props.accessibilityState.checked).toBe(other === tone);
        expect(radio(other).findByType(ToneGlyph).props.color).toBe(
          other === tone ? theme.colors.accentText : theme.colors.badgeEarnedInk,
        );
      }
      expect(glyph('assemble-preview-tone').props.tone).toBe(tone);
      expect(glyph('assemble-formula-tone').props.tone).toBe(tone);
      expect(tree.root.findAll(n => n.props.testID === 'assemble-preview' &&
        n.props.accessibilityLabel === `Mảnh đã chọn: ${toneName(tone, 'vi')}`).length).toBeGreaterThan(0);
      expect(onDone).not.toHaveBeenCalled();
    }
  });

  it('keeps the bottom audio skip available without scoring and localizes the new legend', async () => {
    mockUiLanguage = 'en';
    await setUiLanguage('en');
    const onDone = jest.fn();
    const onSkip = jest.fn();
    const tree = render(<AssembleExerciseView item={baseAssemble} onDone={onDone} onSkip={onSkip} />);
    expect(allTexts(tree)).toEqual(expect.arrayContaining(['Build the syllable', 'Letters', 'Tone marks']));
    const skip = tree.root.findAll(n => n.props.testID === 'assemble-skip' && n.props.accessibilityRole === 'button' && typeof n.props.onPress === 'function')[0]!;
    expect(skip.props.accessibilityLabel).toBe('🔇 Can’t listen now');
    act(() => skip.props.onPress());
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

});

describe('story grading, StoryExerciseView, and lessonSession parity', () => {
  const storyItem: Extract<ExerciseItem, { kind: 'story' }> = {
    kind: 'story',
    key: 'story:st9',
    prompt: 'Nghe truyện rồi trả lời câu hỏi',
    title: 'Gặp bạn mới',
    titleEn: 'Meeting someone new',
    lines: [
      { speaker: 'Lan', text: 'Xin chào!', en: 'Hello!' },
      { speaker: 'Nam', text: 'Chào chị!', en: 'Hi!' },
    ],
    questions: [
      {
        question: 'Câu 1?',
        questionEn: 'Q1?',
        options: ['A', 'B'],
        answer: 'A',
      },
      {
        question: 'Câu 2?',
        questionEn: 'Q2?',
        options: ['C', 'D'],
        answer: 'C',
      },
      {
        question: 'Câu 3?',
        questionEn: 'Q3?',
        options: ['E', 'F'],
        answer: 'E',
      },
    ],
  };

  it('gradeStory matches web thresholds', () => {
    expect(gradeStory(3, 3)).toEqual({ correct: true, quality: 5 });
    expect(gradeStory(2, 3)).toEqual({ correct: true, quality: 3 });
    expect(gradeStory(1, 3)).toEqual({ correct: false, quality: 1 });
  });

  it('StoryExerciseView returns storyScore, selectedStory, correct=right===total, and stops audio on unmount', () => {
    const onDone = jest.fn();
    const tree = render(
      <StoryExerciseView item={storyItem} retryAtEnd onDone={onDone} />,
    );
    expect(allTexts(tree)).not.toContain('Hello!');
    act(() =>
      tree.root
        .findByProps({ accessibilityLabel: 'Hiện bản dịch' })
        .props.onPress(),
    );
    expect(allTexts(tree)).toContain('Hello!');

    act(() =>
      tree.root
        .findByProps({ accessibilityLabel: 'Trả lời câu hỏi →' })
        .props.onPress(),
    );
    expect(mockStopSample).toHaveBeenCalledTimes(1);

    // Answer 2/3 right: A (right), D (wrong), E (right)
    for (const choiceIdx of [0, 1, 0]) {
      act(() =>
        tree.root
          .findByProps({ testID: `story-choice-${choiceIdx}` })
          .props.onPress(),
      );
      if (choiceIdx === 0 && onDone.mock.calls.length === 0) {
        // advance until last
      }
      if (
        tree.root.findAllByProps({ testID: 'lesson-next' }).length > 0
      ) {
        const texts = allTexts(tree).join(' ');
        const isLast = texts.includes('Bạn trả lời đúng');
        if (isLast) {
          expect(texts).toContain('Bạn trả lời đúng 2/3 câu.');
          expect(texts).not.toContain('Bạn sẽ làm lại câu này ở cuối bài.');
        }
        act(() =>
          tree.root.findByProps({ testID: 'lesson-next' }).props.onPress(),
        );
      }
    }

    expect(onDone).toHaveBeenCalledWith({
      key: 'story:st9',
      correct: false,
      skipped: false,
      selectedStory: ['A', 'D', 'E'],
      storyScore: { correct: 2, total: 3, passed: true },
      quality: 3,
      answer: 'C',
      front: 'Gặp bạn mới — Câu 2?',
    });

    act(() => tree.unmount());
    mounted = [];
    expect(mockStopSample).toHaveBeenCalledTimes(2);
  });

  it('lessonSession scores story per question without retrying at 2/3, and keeps test-out as 1 item', () => {
    const s = startSession([{ type: 'story', story: 'st9' }]);
    const result = {
      key: currentEntry(s)!.key,
      correct: false,
      skipped: false,
      storyScore: { correct: 2, total: 3, passed: true },
    };
    const next = answerSession(s, result);
    const outcome = summarizeSession(next);
    expect(next.done).toBe(true);
    expect(outcome).toMatchObject({
      total: 3,
      firstTryCorrect: 2,
      accuracy: 2 / 3,
      mistakes: ['story:st9'],
    });
    expect(lessonXp(outcome)).toBe(17);

    // Legacy boolean saved state still summarizes cleanly
    expect(
      summarizeSession({ ...next, firstTry: { 0: true } }),
    ).toMatchObject({ total: 1, firstTryCorrect: 1, accuracy: 1, mistakes: [] });

    // Test-out counts story as 1 item and ignores skipped trace cards
    let testState = startSession(
      [
        { type: 'trace', glyph: 'a' },
        { type: 'story', story: 'st9' },
      ],
      0,
    );
    testState = answerSession(testState, {
      key: currentEntry(testState)!.key,
      correct: false,
      skipped: true,
    });
    testState = answerSession(testState, {
      key: currentEntry(testState)!.key,
      correct: false,
      skipped: false,
      storyScore: { correct: 2, total: 3, passed: true },
    });
    expect(summarizeSession(testState)).toMatchObject({
      total: 1,
      firstTryCorrect: 1,
      skipped: 0,
    });
  });

  it.each([
    { traces: [true, true], teach: false, skipped: 2 },
    { traces: [true, true], teach: true, skipped: 2 },
    { traces: [false, false], teach: false, skipped: 0 },
    { traces: [false, true], teach: false, skipped: 0 },
    { traces: [], teach: true, skipped: 0 },
  ])(
    'trace skip matrix traces=$traces teach=$teach => skipped=$skipped',
    ({ traces, teach, skipped }) => {
      const refs = traces.map(() => ({ type: 'trace' as const, glyph: 'a' as const }));
      const allRefs = teach
        ? [{ type: 'teach' as const, target: { kind: 'word' as const, id: 'w1' } }, ...refs]
        : refs;
      let s = startSession(allRefs);
      if (teach) {
        s = answerSession(s, {
          key: currentEntry(s)!.key,
          correct: true,
          skipped: false,
        });
      }
      for (const skip of traces) {
        s = answerSession(s, {
          key: currentEntry(s)!.key,
          correct: !skip,
          skipped: skip,
        });
      }
      expect(s.done).toBe(true);
      expect(summarizeSession(s)).toMatchObject({
        total: 0,
        skipped,
        pending: 0,
      });
    },
  );
});
