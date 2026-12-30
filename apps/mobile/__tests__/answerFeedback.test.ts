import { NativeModules, Vibration } from 'react-native';

const mockSettings = { sfx: true, haptics: true };
let mockRecording = false;
let mockLearning = { xpByDay: {} as Record<string, number>, frozenDays: [] as string[] };
jest.mock('../src/more/deviceSettings', () => ({ getDeviceSettings: () => mockSettings }));
jest.mock('@vietlearning/shared/audio/focus', () => ({
  isRecording: () => mockRecording,
  isAudioBusy: () => false,
  onAudioBusyChange: () => () => undefined,
}));
jest.mock('../src/lesson/learningStore', () => ({
  getLearningState: () => mockLearning,
  streakWithFreezes: (xpByDay: Record<string, number>) => Object.keys(xpByDay).length,
}));

// Module gốc phải có mặt trước khi appAudio đọc nó.
const mockPlay = jest.fn();
NativeModules.CuTitAudioEffects = { playSfx: mockPlay, setMusic: jest.fn(), setPaused: jest.fn() };
const { answerFeedback, celebrateFinish, currentStreak } =
  require('../src/lesson/answerFeedback') as typeof import('../src/lesson/answerFeedback');

const vibrate = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => undefined);

beforeEach(() => {
  jest.useFakeTimers();
  mockPlay.mockClear();
  vibrate.mockClear();
  mockSettings.sfx = true;
  mockSettings.haptics = true;
  mockRecording = false;
  mockLearning = { xpByDay: { a: 10 }, frozenDays: [] };
});
afterEach(() => { jest.useRealTimers(); });

test('right and wrong answers have their own sound and vibration', () => {
  answerFeedback(true);
  answerFeedback(false);
  expect(mockPlay.mock.calls).toEqual([['dung'], ['sai']]);
  expect(vibrate.mock.calls).toEqual([[25], [45]]);
});

test('sound and vibration follow their own switches, and nothing sounds into an open mic', () => {
  mockSettings.sfx = false;
  answerFeedback(true);
  expect(mockPlay).not.toHaveBeenCalled();
  expect(vibrate).toHaveBeenCalledTimes(1);
  mockSettings.sfx = true;
  mockSettings.haptics = false;
  mockRecording = true;
  answerFeedback(true);
  expect(mockPlay).not.toHaveBeenCalled();
  expect(vibrate).toHaveBeenCalledTimes(1);
});

test('finishing plays the streak sound only when the day extended the streak', () => {
  celebrateFinish(currentStreak());
  jest.advanceTimersByTime(2000);
  expect(mockPlay.mock.calls).toEqual([['hoan_thanh']]);
  mockPlay.mockClear();
  const before = currentStreak();
  mockLearning = { xpByDay: { a: 10, b: 5 }, frozenDays: [] };
  celebrateFinish(before);
  expect(mockPlay.mock.calls).toEqual([['hoan_thanh']]);
  jest.advanceTimersByTime(900);
  expect(mockPlay.mock.calls).toEqual([['hoan_thanh'], ['chuoi_ngay']]);
});
