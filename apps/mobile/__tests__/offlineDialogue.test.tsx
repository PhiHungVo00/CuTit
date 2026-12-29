let mockUiLanguage: 'vi' | 'en' = 'vi';
let mockDialect: 'north' | 'central' | 'south' = 'north';
const mockAlert = jest.fn();
const mockStopSample = jest.fn();
const mockPlaySample = jest.fn();
const mockRequest = jest.fn();
const mockFetch = jest.fn();
const mockNative = {
  speakOffline: jest.fn(async (_text: string, _rate: number) => undefined),
  speak: jest.fn(async (_text: string, _rate: number) => undefined),
  play: jest.fn(async (_url: string, _rate: number) => undefined),
  stop: jest.fn(async () => undefined),
};
const mockPrefs = () => ({ dialect: mockDialect, speed: 1, voiceId: 'fixture' });
jest.mock('../src/audio/playSample', () => ({
  getCachedSpeechPreferences: () => mockPrefs(),
  getSpeechPreferences: async () => mockPrefs(),
  subscribeSpeechPreferences: () => () => undefined,
  stopSample: (...args: unknown[]) => mockStopSample(...args),
  playSample: (...args: unknown[]) => mockPlaySample(...args),
}));
jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: mockUiLanguage }),
  getDeviceSettings: () => ({ uiLanguage: mockUiLanguage }),
}));
jest.mock('../src/ui/appAlert', () => ({ appAlert: (...args: unknown[]) => mockAlert(...args) }));
jest.mock('@vietlearning/api-client', () => ({
  request: (...args: unknown[]) => mockRequest(...args),
}));

import React from 'react';
import { NativeModules, StyleSheet } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { findLesson, getContentSource, setContentSource } from '../../../packages/content/src/source';
import { localizeText } from '../../../packages/content/src/dialects/dialectMap';
import type { Dialogue } from '../../../packages/content/src/course/dialogues';
import { findNode, runStep, scoreRun } from '../../../packages/exercises/src/dialogue/engine';
import {
  advanceDialogue, chooseDialogueOption, dialogueContentVisible, dialogueSessionOutcome,
  reviewedDialogueForLesson, startDialogue, type DialogueRun,
} from '../src/lesson/dialogueLesson';
import { OfflineDialogueRunner, type OfflineDialogueRunnerProps } from '../src/lesson/OfflineDialogueRunner';
import { theme } from '../src/theme';

const cases = [
  { lessonId: 'u1l5', scenario: 'sc5', dialogueId: 'd-u1', correct: [1, 0, 1, 0], ok: 4, retry: 7 },
  { lessonId: 'u2l5', scenario: 'sc6', dialogueId: 'd-u2', correct: [2, 0, 1, 0], ok: 4, retry: 5 },
  { lessonId: 'u3l5', scenario: 'sc7', dialogueId: 'd-u3', correct: [1, 0, 1, 1], ok: 2, retry: 7 },
] as const;
const actual = (id: string) => {
  const found = findLesson(id)!;
  return { ...found, dialogue: reviewedDialogueForLesson(found.unit, found.lesson)! };
};

const trees: ReactTestRenderer[] = [];
let oldFetch: typeof globalThis.fetch;
function scope() {
  const token = new AbortController();
  const owner = { signal: token.signal, current: () => !token.signal.aborted };
  return { owner, invalidate: () => token.abort() };
}
function props(dialogue: Dialogue): OfflineDialogueRunnerProps {
  return { dialogue, owner: scope().owner, onDone: jest.fn(() => true),
    onClose: jest.fn(), onPractice: jest.fn(), onSeeSummary: jest.fn(), onRevealFeedback: jest.fn() };
}
async function render(p: OfflineDialogueRunnerProps) {
  let tree!: ReactTestRenderer;
  await act(async () => { tree = create(<OfflineDialogueRunner {...p} />); });
  trees.push(tree);
  return tree;
}
function button(tree: ReactTestRenderer, id: string) {
  return tree.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];
}
function text(tree: ReactTestRenderer) {
  return tree.root.findAll(n => typeof n.type === 'string' && typeof n.props.children === 'string')
    .map(n => n.props.children as string).join('\n');
}
async function press(tree: ReactTestRenderer, id: string, twice = false) {
  const handler = button(tree, id).props.onPress;
  await act(async () => { handler(); if (twice) handler(); });
}
async function choose(tree: ReactTestRenderer, index: number) {
  await press(tree, `dialogue-choice-${index}`, true);
  await press(tree, 'dialogue-next', true);
}
function noNetwork() {
  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockPlaySample).not.toHaveBeenCalled();
  expect(mockNative.speak).not.toHaveBeenCalled();
  expect(mockNative.play).not.toHaveBeenCalled();
}

beforeEach(() => {
  mockUiLanguage = 'vi';
  mockDialect = 'north';
  jest.clearAllMocks();
  mockNative.speakOffline.mockResolvedValue(undefined);
  NativeModules.CuTitPlayback = { ...mockNative };
  oldFetch = globalThis.fetch;
  globalThis.fetch = mockFetch as unknown as typeof fetch;
});
afterEach(async () => {
  await act(async () => { while (trees.length) trees.pop()!.unmount(); });
  globalThis.fetch = oldFetch;
  delete NativeModules.CuTitPlayback;
});

describe('real reviewed Web branching content and shared A6 engine', () => {
  test.each(cases)('$lessonId $dialogueId covers every real ending and retains the Web ten-point score', c => {
    const { dialogue, lesson } = actual(c.lessonId);
    expect(lesson.roleplay).toBe(c.scenario);
    expect(dialogue.id).toBe(c.dialogueId);
    expect(dialogue.reviewed).toBe(true);
    expect(dialogue.nodes).toHaveLength(4);
    let ok = 0, retry = 0;
    function visit(run: DialogueRun) {
      if (run.end) {
        const result = dialogueSessionOutcome(dialogue, run);
        const score = scoreRun(run.steps);
        if (run.end === 'end-ok') {
          ok++;
          expect(result).toEqual({ total: 10, firstTryCorrect: Math.round(score.honorificScore * 10),
            accuracy: score.honorificScore, skipped: 0, pending: 0, pendingSpeak: 0, mistakes: [], weakTones: [] });
        } else {
          retry++;
          expect(result).toBeNull();
          expect(dialogueSessionOutcome(dialogue, { ...run, end: 'end-ok' })).toBeNull();
        }
        return;
      }
      expect(run.choices.length).toBeLessThan(5);
      const node = findNode(dialogue, run.nodeId);
      for (const [index] of node.options.entries()) {
        const picked = chooseDialogueOption(dialogue, run, index)!;
        expect(picked.pending?.result).toEqual(runStep(dialogue, run.nodeId, index));
        expect(chooseDialogueOption(dialogue, picked, index)).toBeNull();
        visit(advanceDialogue(picked)!);
      }
    }
    visit(startDialogue(dialogue)!);
    expect({ ok, retry }).toEqual({ ok: c.ok, retry: c.retry });
  });

  test('inactive, missing and unreviewed dialogue hidden without filtering ordinary lessons or mutating the source', () => {
    const { unit, lesson, dialogue } = actual('u1l5');
    const bundle = getContentSource();
    expect(dialogueContentVisible(unit, lesson)).toBe(true);
    expect(reviewedDialogueForLesson({ ...unit, inactive: true }, lesson)).toBeUndefined();
    expect(reviewedDialogueForLesson(unit, { ...lesson, inactive: true })).toBeUndefined();
    expect(dialogueContentVisible(unit, { ...lesson, roleplay: 'not-reviewed' })).toBe(false);
    expect(dialogueContentVisible(unit, { ...lesson, roleplay: undefined })).toBe(true);
    expect(startDialogue({ ...dialogue, reviewed: false })).toBeNull();
    try {
      setContentSource({ ...bundle, dialogues: bundle.dialogues.map(d =>
        d.id === dialogue.id ? { ...d, reviewed: false } : d) });
      expect(reviewedDialogueForLesson(unit, lesson)).toBeUndefined();
      expect(dialogueContentVisible(unit, lesson)).toBe(false);
    } finally { setContentSource(bundle); }
    expect(reviewedDialogueForLesson(unit, lesson)?.id).toBe(dialogue.id);
  });

  test('a final flag or manipulated A6 score cannot synthesize a completion', () => {
    const { dialogue } = actual('u1l5');
    let run = startDialogue(dialogue)!;
    expect(dialogueSessionOutcome(dialogue, { ...run, end: 'end-ok' })).toBeNull();
    for (const i of [0, 0, 1, 0]) run = advanceDialogue(chooseDialogueOption(dialogue, run, i)!)!;
    expect(run.end).toBe('end-ok');
    expect(dialogueSessionOutcome(dialogue, run)?.accuracy).toBeLessThan(1);
    const fabricated = { ...run, steps: run.steps.map(s => ({ ...s, honorificOk: true })) };
    expect(dialogueSessionOutcome(dialogue, fabricated)).toBeNull();
    expect(dialogueSessionOutcome(dialogue, { ...run, choices: [] })).toBeNull();
  });
});

describe('rendered RN scripted dialogue (no Gateway requests)', () => {
  test.each(cases)('$lessonId reaches summary once from genuine correct choices, separate practice exact $scenario', async c => {
    const { dialogue } = actual(c.lessonId);
    const p = props(dialogue);
    const tree = await render(p);
    expect(text(tree)).toContain(dialogue.nodes[0].cutit);
    expect(button(tree, 'dialogue-close')).toBeDefined();
    for (let i = 0; i < c.correct.length; i++) {
      expect(p.onDone).not.toHaveBeenCalled();
      await choose(tree, c.correct[i]);
    }
    expect(text(tree)).toContain('Hoàn thành tình huống!');
    const graded = dialogue.nodes.filter(n => n.a6).length;
    expect(text(tree)).toContain(`Xưng hô đúng ngay lần đầu: ${graded}/${graded}`);
    expect(p.onDone).toHaveBeenCalledTimes(1);
    expect(p.onDone).toHaveBeenCalledWith(expect.objectContaining({ total: 10, firstTryCorrect: 10, accuracy: 1 }));
    await press(tree, 'dialogue-summary', true);
    expect(p.onSeeSummary).toHaveBeenCalledTimes(1);
    expect(p.onPractice).not.toHaveBeenCalled();
    noNetwork();

    const separate = props(dialogue);
    const other = await render(separate);
    for (const i of c.correct) await choose(other, i);
    await press(other, 'dialogue-practice', true);
    expect(separate.onPractice).toHaveBeenCalledTimes(1);
    expect(separate.onPractice).toHaveBeenCalledWith(c.scenario);
    noNetwork();
  });

  test('wrong pronouns visibly marked, genuine lower A6 score can still finish exact reviewed branch', async () => {
    const { dialogue } = actual('u1l5');
    const p = props(dialogue);
    const tree = await render(p);
    await press(tree, 'dialogue-choice-0');
    expect(text(tree)).toContain('Xưng hô gợi ý: “cháu – bác”');
    expect(button(tree, 'dialogue-choice-0').props.accessibilityState).toEqual({ disabled: true, selected: true });
    expect(button(tree, 'dialogue-choice-1').props.accessibilityState).toEqual({ disabled: true, selected: false });
    expect(StyleSheet.flatten(button(tree, 'dialogue-choice-0').props.style).backgroundColor).toBe(theme.colors.dangerSoft);
    expect(StyleSheet.flatten(button(tree, 'dialogue-choice-1').props.style).backgroundColor).toBe(theme.colors.surface2);
    expect(p.onDone).not.toHaveBeenCalled();
    await press(tree, 'dialogue-next');
    for (const i of [0, 1, 0]) await choose(tree, i);
    expect(p.onDone).toHaveBeenCalledTimes(1);
    const score = scoreRun([runStep(dialogue, 'n1', 0), runStep(dialogue, 'n2', 0),
      runStep(dialogue, 'n3', 1), runStep(dialogue, 'n4', 0)]);
    expect(p.onDone).toHaveBeenCalledWith(expect.objectContaining({
      firstTryCorrect: Math.round(10 * score.honorificScore), accuracy: score.honorificScore,
    }));
    noNetwork();
  });

  test('end-retry gives no lesson credit; retry resets and practice from failed branch passes only scenario id', async () => {
    const { dialogue } = actual('u1l5');
    const p = props(dialogue);
    const tree = await render(p);
    await choose(tree, 2);
    expect(text(tree)).toContain('Chưa xong, thử lại nhé');
    expect(p.onDone).not.toHaveBeenCalled();
    expect(button(tree, 'dialogue-summary')).toBeUndefined();
    await press(tree, 'dialogue-retry');
    expect(text(tree)).toContain(dialogue.nodes[0].cutit);
    for (const i of [1, 0, 1, 0]) await choose(tree, i);
    expect(p.onDone).toHaveBeenCalledWith(expect.objectContaining({ accuracy: 1 }));

    const failed = props(dialogue);
    const second = await render(failed);
    await choose(second, 2);
    await press(second, 'dialogue-practice');
    expect(failed.onPractice).toHaveBeenCalledWith('sc5');
    expect(failed.onDone).not.toHaveBeenCalled();
    noNetwork();
  });

  test('English UI retains Vietnamese dialogue, translation and actual local-only audio', async () => {
    mockUiLanguage = 'en';
    mockDialect = 'south';
    const { dialogue } = actual('u2l5');
    const p = props(dialogue);
    const tree = await render(p);
    const node = findNode(dialogue, dialogue.start);
    expect(text(tree)).toContain(localizeText(node.cutit, 'south'));
    expect(text(tree)).toContain(node.cutitEn);
    expect(text(tree)).toContain(node.options[0].textEn);
    expect(tree.root.findAll(n => n.props.testID === 'dialogue-listen-scene' &&
      n.props.accessibilityLabel === 'Listen to the sentence').length).toBeGreaterThan(0);
    await press(tree, 'dialogue-listen-scene');
    await press(tree, 'dialogue-listen-0');
    expect(mockNative.speakOffline).toHaveBeenNthCalledWith(1, localizeText(node.cutit, 'south'), 0.85);
    expect(mockNative.speakOffline).toHaveBeenNthCalledWith(2, localizeText(node.options[0].text, 'south'), 0.85);
    expect(p.onDone).not.toHaveBeenCalled();
    noNetwork();
    delete NativeModules.CuTitPlayback.speakOffline;
    await press(tree, 'dialogue-listen-scene');
    expect(mockAlert).toHaveBeenCalledWith('Could not play audio', 'Try again or check Vietnamese voices on this device.');
    noNetwork();
    NativeModules.CuTitPlayback.speakOffline = mockNative.speakOffline;
  });

  test('owner invalidation interrupts an in-flight local listen without late alert or network fallback', async () => {
    const { dialogue } = actual('u1l5');
    const bound = scope();
    const p = { ...props(dialogue), owner: bound.owner };
    let rejectSpeech!: (err: Error) => void;
    mockNative.speakOffline.mockImplementationOnce(() => new Promise<undefined>((_resolve, reject) => { rejectSpeech = reject; }));
    const tree = await render(p);
    await press(tree, 'dialogue-listen-scene');
    expect(mockNative.speakOffline).toHaveBeenCalledTimes(1);
    await act(async () => { bound.invalidate(); rejectSpeech(new Error('interrupted')); });
    expect(mockNative.stop).toHaveBeenCalledTimes(1);
    expect(mockAlert).not.toHaveBeenCalled();
    expect(p.onDone).not.toHaveBeenCalled();
    noNetwork();
  });

  test('captured old owner or replaced scope cannot complete, practice or navigate', async () => {
    const { dialogue } = actual('u1l5');
    const one = scope();
    const p = { ...props(dialogue), owner: one.owner };
    const tree = await render(p);
    for (const i of [1, 0, 1]) await choose(tree, i);
    await press(tree, 'dialogue-choice-0');
    const staleNext = button(tree, 'dialogue-next').props.onPress;
    await act(async () => { one.invalidate(); staleNext(); });
    expect(p.onDone).not.toHaveBeenCalled();
    expect(tree.toJSON()).toBeNull();

    const old = scope();
    const stale = { ...props(dialogue), owner: old.owner };
    const second = await render(stale);
    for (const i of [1, 0, 1]) await choose(second, i);
    await press(second, 'dialogue-choice-0');
    const oldNext = button(second, 'dialogue-next').props.onPress;
    const newer = { ...stale, owner: scope().owner };
    await act(async () => { second.update(<OfflineDialogueRunner {...newer} />); });
    await act(async () => { oldNext(); });
    expect(stale.onDone).not.toHaveBeenCalled();
    noNetwork();
  });

  test('rejected completion or unreviewed dialogue never displays achievement/summary', async () => {
    const { dialogue } = actual('u1l5');
    const p = { ...props(dialogue), onDone: jest.fn(() => false) };
    const tree = await render(p);
    for (const i of [1, 0, 1, 0]) await choose(tree, i);
    expect(p.onDone).toHaveBeenCalledTimes(1);
    expect(p.onClose).toHaveBeenCalledTimes(1);
    expect(tree.toJSON()).toBeNull();
    const draft = props({ ...dialogue, reviewed: false });
    const hidden = await render(draft);
    expect(hidden.toJSON()).toBeNull();
    expect(draft.onDone).not.toHaveBeenCalled();
    noNetwork();
  });
});
