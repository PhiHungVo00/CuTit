import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';
import type { AssessResponse } from '@vietlearning/contracts/api';
import SpeakExercise, { SpeakResult } from './SpeakExercise';
import { gradeAssess } from './grade';
import type { ExerciseItem } from '../types';

const nativeSpeech = vi.hoisted(() => ({ speak: vi.fn(async () => undefined), stop: vi.fn(async () => undefined) }));
vi.mock('@vietlearning/native', () => ({ getDeviceSpeech: () => nativeSpeech }));

beforeEach(() => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.doUnmock('@vietlearning/audio-dsp');
  vi.doUnmock('@vietlearning/api-client/session');
  nativeSpeech.speak.mockClear();
  nativeSpeech.stop.mockClear();
});

const item: Extract<ExerciseItem, { kind: 'speak' }> = { kind: 'speak', key: 'speak:cs2', prompt: 'Nghe rồi đọc', text: 'Tôi tên là Lan', translation: 'My name is Lan.' };

const result: AssessResponse = {
  transcript: 'tôi tên la nam lắm',
  words: [
    { expected: 'tôi', heard: 'tôi', status: 'correct', expectedTone: 'ngang' },
    { expected: 'tên', heard: null, status: 'missing', expectedTone: 'ngang' },
    { expected: 'là', heard: 'la', status: 'tone', expectedTone: 'huyen', heardTone: 'ngang' },
    { expected: 'lan', heard: 'nam', status: 'wrong', expectedTone: 'ngang', pitch: { score: 30, bestMatch: 'sac' } },
    { expected: null, heard: 'lắm', status: 'extra' }
  ],
  score: 33,
  toneChecked: true,
  mock: false,
  hints: []
};

describe('gradeAssess', () => {
  it('ngưỡng 70; chất lượng SM-2 theo điểm; mock => bỏ qua', () => {
    expect(gradeAssess({ score: 95, mock: false })).toEqual({ correct: true, skipped: false, quality: 5, score: 95 });
    expect(gradeAssess({ score: 82, mock: false }).quality).toBe(4);
    expect(gradeAssess({ score: 70, mock: false })).toMatchObject({ correct: true, quality: 3 });
    expect(gradeAssess({ score: 69.4, mock: false })).toMatchObject({ correct: false, quality: 1 });
    expect(gradeAssess({ score: 0, mock: true })).toMatchObject({ skipped: true, correct: false });
  });
});

describe('SpeakResult', () => {
  it('tô màu từng từ với nhãn đọc màn hình, liệt kê từ thừa và thanh lệch', () => {
    render(<SpeakResult result={result} />);
    const list = screen.getByRole('list', { name: 'Kết quả từng từ' });
    const items = [...list.querySelectorAll('li')];
    expect(items.map((li) => li.dataset.status)).toEqual(['correct', 'missing', 'tone', 'wrong']);
    expect(screen.getByLabelText('là: sai thanh — cần thanh huyền, bạn nói thanh ngang')).toBeTruthy();
    expect(screen.getByLabelText('lan: chưa đúng — bạn nói “nam”')).toBeTruthy();
    expect(screen.getByText('Bạn nói thêm: lắm')).toBeTruthy();
    expect(screen.getByText('“là”: cần thanh huyền, nghe ra thanh ngang')).toBeTruthy();
  });

  it('mock: không tô màu, có ghi chú chưa chấm được chữ', () => {
    render(<SpeakResult result={{ ...result, mock: true, transcript: '', words: result.words.slice(0, 2).map((w) => ({ ...w, status: 'correct' })) }} />);
    expect(screen.getByText(/chưa nối nhận dạng giọng nói/)).toBeTruthy();
    expect([...document.querySelectorAll('li')].every((li) => li.dataset.status === 'unchecked')).toBe(true);
  });
});

describe('SpeakExercise', () => {
  it('luôn có nút “Không nói được lúc này”; lần đầu bấm micro thì hỏi đồng ý gửi giọng nói', () => {
    learnerStore.setState({ consents: {} });
    const onSkip = vi.fn();
    render(<SpeakExercise item={item} onDone={vi.fn()} onSkip={onSkip} />);
    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu đọc câu' }));
    expect(screen.getByRole('dialog', { name: 'Gửi giọng nói để chấm?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Để sau' }));
    expect(learnerStore.getState().consents.voice).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: /Không nói được lúc này/ }));
    expect(onSkip).toHaveBeenCalledOnce();
  });

  it('micro bị từ chối => báo lỗi, vẫn bỏ qua được', async () => {
    learnerStore.setState({ consents: { voice: true } });
    vi.doMock('@vietlearning/audio-dsp', async (orig) => ({
      ...(await orig<typeof import('@vietlearning/audio-dsp')>()),
      AudioCaptureBridge: class {
        record() {
          return Promise.reject(Object.assign(new Error('denied'), { code: 'permission-denied' }));
        }
        cancel() {}
      },
      WebAudioDriver: class {}
    }));
    render(<SpeakExercise item={item} onDone={vi.fn()} onSkip={vi.fn()} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu đọc câu' }));
      await vi.dynamicImportSettled();
    });
    expect((await screen.findByRole('alert')).textContent).toMatch(/micro/);
    expect(screen.getByRole('button', { name: /Không nói được lúc này/ })).toBeTruthy();
    vi.doUnmock('@vietlearning/audio-dsp');
  });
});

/** Synthetic PCM and a specified final assessor result exercise the actual recorder/owner/Next UI.
 * No real microphone, STT provider or production record is used in this deterministic UI fixture. */
async function scoreFixture(scored: AssessResponse) {
  vi.useRealTimers();
  learnerStore.getState().giveConsent('voice');
  const owner = { userId: 'fixture-speak-owner', kind: 'account' as const, providers: [], recoveryCode: null };
  vi.doMock('@vietlearning/api-client/session', () => ({
    AUTH_STORAGE_KEY: 'fixture-speak-auth',
    getAuthSession: () => ({
      info: async () => owner,
      getUserToken: async () => 'fixture-exact-owner-token',
      onUserChange: () => () => undefined,
      onBeforeEnd: () => () => undefined
    })
  }));
  vi.doMock('@vietlearning/audio-dsp', async orig => ({
    ...(await orig<typeof import('@vietlearning/audio-dsp')>()),
    AudioCaptureBridge: class {
      async record() {}
      async finish() {
        const pcm = Float32Array.from({ length: 16000 }, (_, i) => Math.sin(i * .08) * .12);
        return { pcm, sampleRate: 16000, durationMs: 1000 };
      }
      cancel() {}
    },
    WebAudioDriver: class {}
  }));
  const onDone = vi.fn(), onUnavailable = vi.fn();
  let finishScore!: (r: AssessResponse) => void;
  const assess = vi.fn(async (_wav: ArrayBuffer, _text: string, _signal: AbortSignal, getToken: () => Promise<string>) => {
    expect(await getToken()).toBe('fixture-exact-owner-token');
    return new Promise<AssessResponse>(resolve => { finishScore = resolve; });
  });
  render(<SpeakExercise item={item} onDone={onDone} onSkip={vi.fn()} onUnavailable={onUnavailable} assess={assess} />);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu đọc câu' }));
    await vi.dynamicImportSettled();
  });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Dừng ghi âm' }).hasAttribute('disabled')).toBe(false));
  expect(screen.getByRole('button', { name: /Nghe mẫu/ }).hasAttribute('disabled')).toBe(true);
  const speakBefore = nativeSpeech.speak.mock.calls.length;
  expect(fireEvent.click(screen.getByRole('button', { name: 'Nghe chậm' }))).toBe(false);
  expect(nativeSpeech.speak.mock.calls.length).toBe(speakBefore);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Dừng ghi âm' }));
    await vi.dynamicImportSettled();
  });
  await waitFor(() => expect(typeof finishScore).toBe('function'));
  expect(assess).toHaveBeenCalledOnce();
  // The real recorder timers have been cleared before switching the feedback timer to deterministic fake time.
  vi.useFakeTimers();
  await act(async () => finishScore(scored));
  expect(screen.getByRole('button', { name: 'Tiếp →' })).toBeTruthy();
  return { onDone, onUnavailable, assess };
}

const passed: AssessResponse = {
  score: 100, transcript: item.text.toLowerCase(), mock: false, toneChecked: false, hints: [],
  words: item.text.toLowerCase().split(' ').map(w => ({ expected: w, heard: w, status: 'correct' as const }))
};

describe('real verdict auto-next parity', () => {
  it('correct real verdict visible for 600ms, then auto-next once', async () => {
    const h = await scoreFixture(passed);
    expect(screen.getByText('100/100')).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(599));
    expect(h.onDone).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(h.onDone).toHaveBeenCalledOnce();
    expect(h.onDone).toHaveBeenCalledWith(expect.objectContaining({ key: item.key, correct: true, skipped: false, score: 100 }));
  });
  it('manual Next before success timer never consumes same verified result twice', async () => {
    const h = await scoreFixture({ ...passed, score: 95 });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Tiếp →' })));
    expect(h.onDone).toHaveBeenCalledOnce();
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(h.onDone).toHaveBeenCalledOnce();
    expect(h.assess).toHaveBeenCalledOnce();
  });
  it.each([{ ...result, score: 34, mock: false }, { ...result, score: 100, mock: true }])('wrong/mock result never auto-next; manual still available', async scored => {
    const h = await scoreFixture(scored);
    await act(async () => vi.advanceTimersByTimeAsync(1200));
    expect(h.onDone).not.toHaveBeenCalled();
    expect(h.onUnavailable).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Tiếp →' })));
    if (scored.mock) expect(h.onUnavailable).toHaveBeenCalledOnce();
    else expect(h.onDone).toHaveBeenCalledWith(expect.objectContaining({ correct: false, score: 34 }));
  });
  it('a high score without any recognized transcript does not auto-next', async () => {
    const h = await scoreFixture({ ...passed, transcript: '' });
    await act(async () => vi.advanceTimersByTimeAsync(1200));
    expect(h.onDone).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Tiếp →' })).toBeTruthy();
  });
  it('revoking consent before the success timer cancels Next', async () => {
    const h = await scoreFixture(passed);
    await act(async () => learnerStore.getState().revokeConsent('voice'));
    await act(async () => vi.advanceTimersByTimeAsync(1200));
    expect(h.onDone).not.toHaveBeenCalled();
  });
});
