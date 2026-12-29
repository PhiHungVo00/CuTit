let mockUiLanguage: 'vi' | 'en' = 'vi';
const mockPlaySample = jest.fn(async (..._args: unknown[]) => undefined);
const mockRequest = jest.fn();
const mockFeedback = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
jest.mock('../src/audio/playSample', () => ({
  playSample: (...args: unknown[]) => mockPlaySample(...args),
  stopSample: jest.fn(),
  getSpeechPreferences: async () => ({ dialect: 'north' }),
}));
jest.mock('../src/lesson/answerFeedback', () => ({ answerFeedback: (correct: boolean) => mockFeedback(correct) }));
jest.mock('../src/auth/session', () => ({ session: { info: async () => null, getToken: async () => null }, onAccountLocked: () => () => {} }));
jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: mockUiLanguage, listening: true, speaking: true }),
  getDeviceSettings: () => ({ uiLanguage: mockUiLanguage }),
  useDeviceSettingsReady: () => true,
  useReduceMotion: () => true,
}));
jest.mock('@vietlearning/api-client', () => ({
  ...jest.requireActual('@vietlearning/api-client'),
  request: (...args: unknown[]) => mockRequest(...args),
}));

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { buildItem, type ExerciseItem, type ExerciseResult } from '../src/lesson/buildExercise';
import { getCourse, type ExerciseRef } from '../src/lesson/contentData';
import { ContourChart } from '../src/lesson/ContourChart';
import { BuildExerciseView, ChoiceExerciseView, TeachCardView } from '../src/lesson/ExerciseViews';

const refs = getCourse().units.flatMap(unit => [...unit.lessons.flatMap(l => l.exercises), ...unit.testOut]);
const first = <T extends ExerciseRef['type']>(type: T, ok: (ref: Extract<ExerciseRef, { type: T }>) => boolean = () => true) =>
  refs.find(ref => ref.type === type && ok(ref as Extract<ExerciseRef, { type: T }>)) as Extract<ExerciseRef, { type: T }>;
type Item<K extends ExerciseItem['kind']> = Extract<ExerciseItem, { kind: K }>;

let tree: ReactTestRenderer | undefined;
const render = async (node: React.ReactElement) => {
  await act(async () => { tree = create(node); });
  return tree!;
};
const texts = () => tree!.root.findAll(n => typeof n.type === 'string' && typeof n.props.children === 'string')
  .map(n => n.props.children as string).join('\n');
const press = (testID: string) => act(async () => {
  tree!.root.findAll(n => n.props.testID === testID && typeof n.props.onPress === 'function')[0].props.onPress();
});

beforeEach(() => {
  mockUiLanguage = 'vi';
  mockPlaySample.mockClear();
  mockRequest.mockReset();
  mockFeedback.mockClear();
});
afterEach(async () => {
  await act(async () => { tree?.unmount(); });
  tree = undefined;
});

// Mẫu câu tiếng Việt của giao diện; nội dung học (từ, câu, cảnh) vẫn là tiếng Việt ở cả hai ngôn ngữ.
const VI_UI = /nghĩa là gì|Chọn từ tiếng Việt|Nghe và chọn|Điền vào|Bạn tự xưng|Người miền|Xếp thành câu|Đọc to|Bạn xưng là gì|Nghe truyện|Ghép thành|Tô theo|Hình này|Nghe rồi đọc|Câu đầy đủ|: Bắc “/;

test('English learners get English prompts, and the language never changes the answer or the order of options', () => {
  const problems: string[] = [];
  for (const ref of refs) {
    const vi = buildItem(ref, 11, 4, 'south', 'vi');
    const en = buildItem(ref, 11, 4, 'south', 'en');
    const label = 'prompt' in en ? en.prompt : '';
    if (VI_UI.test(label) || (en.kind === 'choice' && VI_UI.test(en.explanation))) problems.push(`${en.key}: ${label}`);
    if (en.kind === 'choice' && vi.kind === 'choice' &&
      (en.answer !== vi.answer || en.options.join('|') !== vi.options.join('|'))) problems.push(`${en.key}: options differ`);
    if (en.kind === 'choice' && en.variant === 'situation' && !en.hint) problems.push(`${en.key}: scene not translated`);
  }
  expect(problems).toEqual([]);
});

test('the default language is the one the app is set to', () => {
  const ref = first('fill');
  expect(buildItem(ref, 1)).toMatchObject({ prompt: 'Điền vào chỗ trống' });
  mockUiLanguage = 'en';
  expect(buildItem(ref, 1)).toMatchObject({ prompt: 'Fill in the blank' });
});

test('a wrong choice explains the word that was picked, but only when its meaning is unambiguous', () => {
  const ref = first('meaning', r => r.dir === 'vi-en');
  const item = buildItem(ref, 3) as Item<'choice'>;
  expect(item.glosses?.[item.answer]).toBeUndefined();
  const known = item.options.filter(option => item.glosses?.[option]);
  expect(known.length).toBeGreaterThan(0);
  expect(item.glosses![known[0]]).toMatch(/^“.+” = .+\.$/);
});

test('explaining a wrong choice sends the question once and shows plain text', async () => {
  const item = buildItem(first('meaning', r => r.dir === 'vi-en'), 3) as Item<'choice'>;
  mockUiLanguage = 'en';
  mockRequest.mockResolvedValue({ explanation: '<b>plain</b>', tip: 'A tip', mock: false, cached: false });
  await render(<ChoiceExerciseView item={item} retryAtEnd onDone={jest.fn()} />);
  const wrong = item.options.findIndex(option => option !== item.answer);
  await press(`lesson-choice-${wrong}`);
  await press('lesson-explain');
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(mockRequest).toHaveBeenCalledWith('/v1/practice/explain', expect.objectContaining({
    body: { kind: 'choice', question: item.prompt, answer: item.answer, userAnswer: item.options[wrong], language: 'en' },
  }));
  expect(tree!.root.findAll(n => n.props.children === '<b>plain</b>').length).toBeGreaterThan(0);
  expect(tree!.root.findAll(n => n.props.testID === 'lesson-explain')).toHaveLength(0);
});

test('a failed explanation can be asked again and never blocks the next question', async () => {
  const item = buildItem(first('meaning'), 3) as Item<'choice'>;
  const onDone = jest.fn();
  mockRequest.mockRejectedValue(new Error('offline'));
  await render(<ChoiceExerciseView item={item} onDone={onDone} />);
  await press(`lesson-choice-${item.options.findIndex(option => option !== item.answer)}`);
  await press('lesson-explain');
  expect(texts()).toContain('Chưa lấy được lời giải thích');
  await press('lesson-explain');
  expect(mockRequest).toHaveBeenCalledTimes(2);
  await press('lesson-next');
  expect(onDone).toHaveBeenCalledTimes(1);
});

test('a right answer offers no explanation request', async () => {
  const item = buildItem(first('meaning'), 3) as Item<'choice'>;
  await render(<ChoiceExerciseView item={item} onDone={jest.fn()} />);
  await press(`lesson-choice-${item.options.indexOf(item.answer)}`);
  expect(tree!.root.findAll(n => n.props.testID === 'lesson-explain')).toHaveLength(0);
});

test('the right or wrong sound comes with the tap, once, not with the next button', async () => {
  const item = buildItem(first('meaning'), 3) as Item<'choice'>;
  await render(<ChoiceExerciseView item={item} onDone={jest.fn()} />);
  expect(mockFeedback).not.toHaveBeenCalled();
  await press(`lesson-choice-${item.options.findIndex(option => option !== item.answer)}`);
  expect(mockFeedback.mock.calls).toEqual([[false]]);
  await press('lesson-next');
  expect(mockFeedback).toHaveBeenCalledTimes(1);
});

test('a listening question plays once by itself', async () => {
  const item = buildItem(first('listen'), 3) as Item<'choice'>;
  await render(<ChoiceExerciseView item={item} pack="u1" onDone={jest.fn()} />);
  expect(mockPlaySample).toHaveBeenCalledTimes(1);
  expect(mockPlaySample).toHaveBeenCalledWith(item.speak, { pack: 'u1' });
});

test('the sentence builder waits for every piece, says what is wrong and reports the tapped order', async () => {
  const ref = first('build', r => (buildItem(r, 1) as Item<'build'>).sentence.tokens.length >= 3);
  const item = buildItem(ref, 1) as Item<'build'>;
  const onDone = jest.fn<void, [ExerciseResult]>();
  await render(<BuildExerciseView item={item} seed={1} onDone={onDone} />);
  const check = () => tree!.root.findAll(n => n.props.accessibilityLabel === 'Kiểm tra' && typeof n.props.onPress === 'function')[0];
  const tapWord = (text: string) => act(async () => {
    tree!.root.findAll(n => typeof n.props.onPress === 'function' && n.props.disabled === false &&
      n.findAll(c => c.props.children === text).length > 0).at(-1)!.props.onPress();
  });
  const order = item.sentence.accepted[0];
  for (const index of order.slice(0, -1)) await tapWord(item.sentence.tokens[index].text);
  expect(check().props.disabled).toBe(true);
  await tapWord(item.sentence.tokens[order.at(-1)!].text);
  expect(check().props.disabled).toBe(false);
  await act(async () => check().props.onPress());
  expect(mockFeedback.mock.calls).toEqual([[true]]);
  await press('lesson-next');
  expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ correct: true, quality: 4 }));
  expect(onDone.mock.calls[0][0].selected).toHaveLength(item.sentence.tokens.length);
});

test('tone cards of the intro show how the tone sounds with a sample-only chart', async () => {
  const lessons = getCourse().units.find(unit => unit.id === 'u0b')!.lessons;
  const teach = lessons.flatMap(l => l.exercises).filter(ref => ref.type === 'teach' && ref.target.kind === 'syllable');
  const shown: string[] = [];
  for (const ref of teach) {
    await render(<TeachCardView item={buildItem(ref, 1) as Item<'teach'>} onDone={jest.fn()} />);
    const charts = tree!.root.findAllByType(ContourChart);
    if (charts.length) {
      shown.push((buildItem(ref, 1) as Item<'teach'>).text);
      expect(charts[0].props.referenceOnly).toBe(true);
      expect(texts()).not.toContain('Giọng của bạn');
    }
    await act(async () => { tree?.unmount(); });
  }
  expect(shown.length).toBeGreaterThanOrEqual(6);
});
