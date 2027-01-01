import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { playSample } from '../src/audio/playSample';
import { LessonDialogue } from '../src/lesson/LessonDialogue';
import { getCourse, type Dialogue } from '../src/lesson/contentData';
import { LessonScreen } from '../src/lesson/LessonScreen';

let mockLanguage = 'vi';
let mockTestedOut: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
jest.mock('../src/more/deviceSettings', () => ({ useDeviceSettings: () => ({ uiLanguage: mockLanguage }) }));
jest.mock('../src/audio/appAudio', () => ({ playSfx: jest.fn() }));
jest.mock('../src/audio/playSample', () => ({
  getSpeechPreferences: async () => ({ dialect: 'north' }),
  playSample: jest.fn(),
  stopSample: jest.fn(),
}));
jest.mock('../src/lesson/learningStore', () => ({
  useLearningState: () => ({ lessons: {}, testedOut: mockTestedOut, onboarding: { skipIntro: true }, xpByDay: {} }),
  loadLessonDraft: async () => undefined,
  completeLesson: () => ({ xp: 10, freezeEarned: false }),
}));
jest.mock('../src/lesson/answerFeedback', () => ({ currentStreak: () => 0 }));
jest.mock('../src/lesson/DailyQuestReview', () => ({ DAILY_QUEST_PREVIEW: false }));
jest.mock('../src/lesson/BadgeNotice', () => ({ BadgeNotice: () => null }));
jest.mock('../src/lesson/EarnedMoment', () => ({ EarnedMoment: () => null, isFirstXpOfDay: () => false }));
jest.mock('../src/lesson/SessionRunner', () => ({ SessionRunner: () => null }));

const a6 = { speaker: 'cháu', listener: 'bà' };
const dialogue: Dialogue = {
  id: 'fixture', unit: 'u1', aiScenarioId: 'fixture', title: 'Chào bà', titleEn: 'Greeting grandma',
  reviewed: true, start: 'start', nodes: [{
    id: 'start', cutit: 'Chào cháu!', cutitEn: 'Hello, dear!', a6,
    options: [
      { text: 'Cháu chào bà!', textEn: 'Hello, grandma!', next: 'end-ok', a6 },
      { text: 'Tớ chào cậu!', textEn: 'Hi, friend!', next: 'end-retry', a6: { speaker: 'tớ', listener: 'cậu' } },
    ],
  }],
};

let tree: ReactTestRenderer;
const onDone = jest.fn();
const onFeedbackLayout = jest.fn();
const byId = (testID: string) => tree.root.findAll(node => typeof node.type === 'string' && node.props.testID === testID)[0];
const button = (id: string) => tree.root.findAll(node => node.props.testID === id && typeof node.props.onPress === 'function')[0]!;
const press = async (id: string) => act(async () => { button(id).props.onPress(); });
const texts = () => tree.root.findAllByType(Text).map(node => node.props.children);

async function render() {
  await act(async () => {
    tree = create(<LessonDialogue dialogue={dialogue} pack="u1" onClose={jest.fn()} onDone={onDone} onFeedbackLayout={onFeedbackLayout} />);
  });
}

beforeEach(() => { mockLanguage = 'vi'; jest.clearAllMocks(); });
afterEach(async () => { await act(async () => tree?.unmount()); });

test('end-ok chỉ ghi hoàn thành sau khi bấm Tiếp tục', async () => {
  await render();
  await press('dialogue-opt-0');
  expect(onDone).not.toHaveBeenCalled();
  await press('dialogue-next');
  expect(byId('dialogue-end-ok')).toBeDefined();
  expect(onDone).toHaveBeenCalledTimes(1);
  expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ accuracy: 1, firstTryCorrect: 10 }));
});

test('xưng hô sai hiện lời sửa và báo khi phản hồi đã bố trí, end-retry cho làm lại', async () => {
  await render();
  expect(texts()).not.toContain('Hello, dear!');
  await press('dialogue-opt-1');
  const feedback = tree.root.findByType(LessonDialogue).findAllByType(View)
    .find(node => node.props.testID === 'dialogue-feedback');
  expect(feedback?.props.accessibilityRole).toBe('alert');
  expect(texts()).toContain('Xưng hô gợi ý: “cháu – bà”');
  act(() => feedback?.props.onLayout());
  expect(onFeedbackLayout).toHaveBeenCalledTimes(1);
  await press('dialogue-next');
  expect(byId('dialogue-end-retry')).toBeDefined();
  expect(onDone).not.toHaveBeenCalled();
  await press('dialogue-retry');
  expect(byId('dialogue-opt-0')).toBeDefined();
  expect(byId('dialogue-feedback')).toBeUndefined();
});

test('mỗi nút nghe phát đúng câu tiếng Việt, có vùng chạm 44 và không chọn đáp án', async () => {
  mockLanguage = 'en';
  await render();
  expect(texts()).toEqual(expect.arrayContaining(['Hello, dear!', 'Hello, grandma!', 'Hi, friend!']));
  for (const [id, label] of [['dialogue-listen-0', 'Play line A'], ['dialogue-listen-1', 'Play line B']]) {
    const control = button(id);
    expect(control.props.accessibilityLabel).toBe(label);
    expect(StyleSheet.flatten(control.props.style({ pressed: false }))).toMatchObject({ width: 44, height: 44 });
    await press(id);
  }
  await press('dialogue-listen');
  expect(jest.mocked(playSample).mock.calls).toEqual([
    ['Cháu chào bà!', { pack: 'u1' }], ['Tớ chào cậu!', { pack: 'u1' }], ['Chào cháu!', { pack: 'u1' }],
  ]);
  expect(byId('dialogue-feedback')).toBeUndefined();
  await press('dialogue-opt-0');
  await press('dialogue-listen-0');
  expect(playSample).toHaveBeenLastCalledWith('Cháu chào bà!', { pack: 'u1' });
  expect(onDone).not.toHaveBeenCalled();
});

test('tổng kết tình huống bỏ qua unit đã vượt và Về lộ trình mở tab Học', async () => {
  const topics = getCourse().units.filter(unit => !unit.group);
  const [first, second, third] = topics;
  const lesson = first.lessons.find(item => item.roleplay)!;
  mockTestedOut = { [first.id]: '2027-01-01', [second.id]: '2027-01-01' };
  const onOpen = jest.fn();
  const onBack = jest.fn();
  await act(async () => { tree = create(<LessonScreen lessonId={lesson.id} onOpen={onOpen} onBack={onBack} />); });
  expect(texts()).toContain(lesson.title);
  act(() => tree.root.findByType(LessonDialogue).props.onDone({
    total: 10, firstTryCorrect: 10, accuracy: 1, skipped: 0, pending: 0, pendingSpeak: 0, mistakes: [], weakTones: [],
  }));
  await press('dialogue-see-summary');
  await press('lesson-summary-next');
  await press('lesson-summary-path');
  expect(onOpen.mock.calls).toEqual([[`/bai-hoc/${third.lessons[0].id}`], ['/']]);
  expect(onBack).not.toHaveBeenCalled();
});
