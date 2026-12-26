import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BUNDLED, setContentSource, TONE_SETS } from '@vietlearning/content';
import { playText } from '@vietlearning/exercises';
import { learnerStore } from '@vietlearning/state';
import { MemoryRouter } from 'react-router-dom';

const sfx = vi.hoisted(() => [] as string[]);
const rec = vi.hoisted(() => ({ value: { status: 'idle', error: null, result: null as unknown, level: 0, start: vi.fn(), stop: vi.fn() } }));
vi.mock('@vietlearning/shared/audio', () => ({ playSfx: (n: string) => sfx.push(n) }));
vi.mock('@vietlearning/native', () => ({ canOpenAppSettings: () => false, openAppSettings: vi.fn(), getDeviceSpeech: () => ({ speak: vi.fn(async () => undefined) }) }));
vi.mock('@vietlearning/exercises', async (orig) => ({
  ...(await orig<typeof import('@vietlearning/exercises')>()),
  playText: vi.fn(async () => undefined),
  prefetchPack: vi.fn(async () => undefined),
  useToneRecorder: () => rec.value,
  ContourChart: () => null
}));

import { minimalPairQuestion } from './gym/toneGymModel';
import { ToneGymScreen } from './gym/ToneGymScreen';
import { ToneLabScreen } from './components/ToneLabScreen';

const mood = (m: string) => (screen.queryAllByRole('img') as HTMLImageElement[]).some((i) => i.src.includes(`cutit-${m}`));
const gymMood = (m: string) => document.querySelector(`img[data-mood="${m}"]`) !== null;

beforeEach(() => {
  sfx.length = 0;
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  window.history.pushState({}, '', '/?seed=7');
});
afterEach(() => {
  cleanup();
  learnerStore.getState().reset();
  setContentSource(BUNDLED);
});

describe('Phòng tập thanh điệu: phản hồi đúng/sai', () => {
  it('chọn đúng ⇒ sfx "dung" + Cu Tít "khen"', () => {
    render(<MemoryRouter><ToneGymScreen /></MemoryRouter>);
    const q = minimalPairQuestion(7)!;
    fireEvent.click(screen.getByRole('button', { name: q.options.find((o) => o.tone === q.answer)!.vi }));
    expect(sfx).toEqual(['dung']);
    expect(gymMood('khen')).toBe(true);
  });

  it('chọn sai ⇒ sfx "sai" + Cu Tít "dong-vien"', () => {
    render(<MemoryRouter><ToneGymScreen /></MemoryRouter>);
    const q = minimalPairQuestion(7)!;
    fireEvent.click(screen.getByRole('button', { name: q.options.find((o) => o.tone !== q.answer)!.vi }));
    expect(sfx).toEqual(['sai']);
    expect(gymMood('dong-vien')).toBe(true);
  });

  it('shows feedback for published words when playback produces no audio', () => {
    setContentSource({
      ...BUNDLED,
      deprecatedLearnerIds: { toneSets: TONE_SETS.map(({ id }) => id) },
      toneSets: [{ id: 'ts-1', base: 'vong', reviewed: true, forms: {
        ngang: { vi: 'vong', en: 'spirit' }, huyen: { vi: 'vòng', en: 'ring' },
      } }],
    });
    render(<MemoryRouter><ToneGymScreen /></MemoryRouter>);
    const question = minimalPairQuestion(7)!;
    expect(playText).toHaveBeenCalledWith(question.word);
    fireEvent.click(screen.getByRole('button', { name: question.word }));
    expect(gymMood('khen')).toBe(true);
    expect(screen.getByRole('status').textContent).toContain('ring');
  });
});

describe('Luyện thanh điệu bằng giọng: phản hồi theo điểm', () => {
  const withResult = (score: number, bestMatch: string) => {
    rec.value = { ...rec.value, status: 'done', result: { contour: [], targetScore: { score }, bestMatch, medianHz: 200, processingMs: 5 } };
  };
  it('hiện các thanh tiếng Việt ở dạng Unicode NFC', () => {
    rec.value = { status: 'idle', error: null, result: null, level: 0, start: vi.fn(), stop: vi.fn() };
    render(<MemoryRouter><ToneLabScreen /></MemoryRouter>);
    const labels = screen.getAllByRole('radio').map((r) => r.querySelector('small')?.textContent);
    expect(labels).toEqual(['ngang', 'huyền', 'sắc', 'hỏi', 'ngã', 'nặng']);
    expect(labels.every((s) => s === s?.normalize('NFC'))).toBe(true);
  });

  it('moves focus and selection through the tone radio group with arrow keys', () => {
    rec.value = { status: 'idle', error: null, result: null, level: 0, start: vi.fn(), stop: vi.fn() };
    render(<MemoryRouter><ToneLabScreen /></MemoryRouter>);
    const radios = screen.getAllByRole('radio');
    const currentIndex = radios.findIndex((radio) => radio.getAttribute('aria-checked') === 'true');
    const current = radios[currentIndex];
    const next = radios[(currentIndex + 1) % radios.length];

    expect(radios.filter((radio) => radio.getAttribute('tabindex') === '0')).toHaveLength(1);
    fireEvent.keyDown(current, { key: 'ArrowRight' });

    expect(next.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(next);
  });

  it('điểm tốt và đúng thanh ⇒ "dung" + "khen"', () => {
    withResult(90, 'sac');
    render(<MemoryRouter><ToneLabScreen /></MemoryRouter>);
    expect(sfx).toEqual(['dung']);
    expect(mood('an-mung')).toBe(true);
  });
  it('điểm thấp ⇒ "sai" + "dong-vien"', () => {
    withResult(20, 'huyen');
    render(<MemoryRouter><ToneLabScreen /></MemoryRouter>);
    expect(sfx).toEqual(['sai']);
    expect(mood('dong-vien')).toBe(true);
  });
});
