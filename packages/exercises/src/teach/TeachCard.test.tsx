import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BUNDLED, PitchReferenceFlyweight, setContentSource, type Syllable, type Unit } from '@vietlearning/content';
import { learnerStore } from '@vietlearning/state';
import { buildItem } from '../build';
import { ExerciseView } from '../ExerciseView';
import type { ExerciseItem } from '../types';

const { playText, mediaUrl } = vi.hoisted(() => ({ playText: vi.fn(), mediaUrl: vi.fn() }));
vi.mock('../audio/coursePlayer', () => ({ playText }));
vi.mock('../media/mediaPacks', async (original) => ({ ...await original<object>(), mediaUrl }));

const item: ExerciseItem = { kind: 'teach', key: 'teach:s1', text: 'bò', sound: 'bò', meaning: 'cow', note: 'B + o', image: 'm1', voice: 'north' };

beforeEach(() => learnerStore.getState().setPreferences({ uiLanguage: 'en', dialect: 'south' }));
afterEach(() => {
  cleanup();
  setContentSource(BUNDLED);
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it('hiện hình và nhãn tiếng Anh, đọc chữ theo giọng chỉ định rồi hoàn tất thẻ', async () => {
  mediaUrl.mockReturnValue('https://example.test/cow.svg');
  const onDone = vi.fn();
  render(<ExerciseView item={item} onDone={onDone} />);
  expect(await screen.findByRole('img', { name: 'A cow' })).toBeTruthy();
  expect(screen.getByText('B + o')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
  expect(playText).toHaveBeenCalledWith('bò', 'north');
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(onDone).toHaveBeenCalledWith({ key: item.key, correct: true, skipped: false, quality: 5, answer: 'bò' });
});

it('thiếu tranh vẫn hiện chữ, nghĩa và nút nghe', () => {
  render(<ExerciseView item={{ ...item, voice: undefined }} onDone={vi.fn()} />);
  expect(screen.queryByRole('img')).toBeNull();
  expect(screen.getByRole('heading', { name: 'bò' })).toBeTruthy();
  expect(screen.getByText('cow')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
  expect(playText).toHaveBeenCalledWith('bò', 'south');
});

const syllables: Syllable[] = [
  { id: 'y900', text: 'bàn', onset: 'l2', rime: 'r900', tone: 'huyen', reviewed: true },
  { id: 'y901', text: 'àn', onset: null, rime: 'r900', tone: 'huyen', reviewed: true },
  { id: 'y902', text: 'mã', onset: 'l22', rime: 'l1', tone: 'nga', reviewed: true },
];

function teachSyllable(index: number, inToneLesson = false) {
  const { id, text } = syllables[index]!;
  const unit: Unit = {
    id: 'u0b', level: 'A1', title: 'Dấu thanh', titleEn: 'Tones', icon: 'book', reviewed: true, testOut: [],
    lessons: [{ id: 'u0bl1', title: 'Thanh', titleEn: 'Tone', exercises: inToneLesson ? [{ type: 'teach', target: { kind: 'syllable', id } }] : [] }],
  };
  setContentSource({
    ...BUNDLED, syllables, rimes: [{ id: 'r900', text: 'an', reviewed: true }],
    course: { ...BUNDLED.course, units: [unit] },
  });
  return render(<ExerciseView item={{ kind: 'teach', key: `teach:syllable:${id}`, text }} onDone={vi.fn()} />);
}

it.each([{ language: 'vi', name: 'huyền' }, { language: 'en', name: 'falling tone' }] as const)(
  'tách tiếng và đánh dấu ngôn ngữ cho từng phần ($language)', async ({ language, name }) => {
    learnerStore.getState().setPreferences({ uiLanguage: language });
    teachSyllable(0);
    const tone = await screen.findByText(name);
    expect(tone.closest('[lang]')).toHaveProperty('lang', language);
    expect(screen.getByText('b + an').closest('[lang]')).toHaveProperty('lang', 'vi');
    expect(tone.parentElement?.textContent).toBe(`b + an + ${name}`);
  },
);

it('bỏ âm đầu rỗng khỏi dòng tách tiếng', async () => {
  teachSyllable(1);
  expect((await screen.findByText('falling tone')).parentElement?.textContent).toBe('an + falling tone');
});

it.each(['vi', 'en'] as const)('hiện mô tả, đường nét và ghi chú miền cho thanh ngã trong u0b (%s)', async (language) => {
  learnerStore.getState().setPreferences({ uiLanguage: language });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  try {
    teachSyllable(2, true);
    const reference = PitchReferenceFlyweight.get('nga');
    const name = language === 'vi' ? 'ngã' : reference.nameEn.toLowerCase();
    expect(await screen.findByText(name)).toBeTruthy();
    expect(screen.getByText(language === 'vi' ? reference.description : reference.descriptionEn)).toBeTruthy();
    expect(screen.getByText(language === 'vi' ? 'Miền Nam đọc ngã gần giống hỏi.' : 'In the South, ngã sounds close to hỏi.')).toBeTruthy();
    expect(screen.getByRole('img', { name: language === 'vi' ? 'Biểu đồ cao độ mẫu' : 'Sample pitch chart' })).toBeTruthy();
    expect(screen.queryByText(language === 'vi' ? 'Giọng của bạn' : 'Your voice')).toBeNull();
  } finally {
    vi.restoreAllMocks();
  }
});

it.each([false, true])('chỉ hiện mô tả thanh cho mẫu a với m/l/c được dạy ở u0b (%s)', async (inToneLesson) => {
  teachSyllable(inToneLesson ? 0 : 2, inToneLesson);
  await screen.findByText(inToneLesson ? 'falling tone' : PitchReferenceFlyweight.get('nga').nameEn.toLowerCase());
  expect(screen.queryByRole('img')).toBeNull();
});

it.each(['vi', 'en'] as const)('thẻ vần dựng từ dữ liệu thật: chữ lớn, nghe được và hiện ghi chú miền (%s)', (language) => {
  learnerStore.getState().setPreferences({ uiLanguage: language });
  const rime = BUNDLED.rimes.find((entry) => entry.regionNote && entry.regionNoteEn)!;
  const card = buildItem({ type: 'teach', target: { kind: 'rime', id: rime.id } }, 1);
  render(<ExerciseView item={card} onDone={vi.fn()} />);
  expect(screen.getByRole('heading', { name: rime.text }).classList.contains('teach-glyph')).toBe(true);
  expect(screen.queryByRole('img')).toBeNull();
  expect(screen.getByText((language === 'vi' ? rime.regionNote : rime.regionNoteEn)!)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: language === 'vi' ? 'Nghe' : 'Listen' }));
  expect(playText).toHaveBeenCalledWith(rime.text, 'south');
});
