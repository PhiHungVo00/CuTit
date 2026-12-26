import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { BUNDLED, getCourse, setContentSource } from '@vietlearning/content';
import { learnerStore } from '@vietlearning/state';
import { progressStore, totalXp } from '@vietlearning/state/progress';
import type { SessionOutcome } from '../session/SessionRunner';
import { questionCount } from '../path/visibility';
import { TestOutScreen } from './TestOutScreen';

vi.mock('../session/useSessionPacks', () => ({ useSessionPacks: vi.fn() }));
const fake = vi.hoisted(() => ({ outcome: null as SessionOutcome | null }));
vi.mock('../session/SessionRunner', () => ({
  SessionRunner: ({ refs, maxRetries, onFinish }: { refs: unknown[]; maxRetries: number; onFinish(o: SessionOutcome): void }) => (
    <><output>{refs.length}/{maxRetries}</output>
      <button type="button" onClick={() => { if (fake.outcome) onFinish(fake.outcome); }}>Kết thúc thử</button>
    </>
  )
}));

afterEach(() => {
  cleanup();
  setContentSource(BUNDLED);
  learnerStore.getState().reset();
  progressStore.getState().resetProgress();
  fake.outcome = null;
});

it.each([
  ['vi', 'Kiểm tra vượt “Nguyên âm”', 'Số câu hỏi', 'Đúng tối thiểu', 'Bắt đầu kiểm tra', 'Về lộ trình'],
  ['en', 'Test out of “Vowels”', 'Questions', 'Pass mark', 'Start the test', 'Back to path']
] as const)('mở bài kiểm tra (%s): hiện số câu, mức đạt và bắt đầu đúng một lần mỗi câu', (lang, title, count, pass, start, back) => {
  const fixture = structuredClone(BUNDLED);
  const unit = fixture.course.units.find((u) => u.id === 'u1')!;
  unit.title = 'Nguyên âm';
  unit.titleEn = 'Vowels';
  unit.testOut = [{ type: 'teach', target: { kind: 'letter', id: 'l1' } }, ...unit.testOut.slice(0, 3)];
  setContentSource(fixture);
  learnerStore.getState().setPreferences({ uiLanguage: lang });
  render(<MemoryRouter initialEntries={['/kiem-tra/u1']}>
    <Routes><Route path="/kiem-tra/:unitId" element={<TestOutScreen />} /></Routes>
  </MemoryRouter>);
  expect(screen.getByRole('heading', { level: 1, name: title })).toBeTruthy();
  expect(screen.getByText(count).nextElementSibling?.textContent).toBe('3');
  expect(screen.getByText(pass).nextElementSibling?.textContent).toBe('80%');
  expect(screen.getByRole('link', { name: back }).getAttribute('href')).toBe('/');
  expect(screen.getAllByRole('button')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: start }));
  expect(screen.getByRole('status').textContent).toBe('4/0');
});

it('bỏ sót một câu không được vượt, thử lại đủ đề thì chỉ ghi XP bài kiểm tra', async () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  const count = questionCount(getCourse().units.find((unit) => unit.id === 'u1')!.testOut);
  fake.outcome = { total: count - 2, firstTryCorrect: count - 2, accuracy: 1, mistakes: [], skipped: 1, pending: 0, pendingSpeak: 0, weakTones: [] };
  const openTest = () => render(<MemoryRouter initialEntries={['/kiem-tra/u1']}>
    <Routes><Route path="/kiem-tra/:unitId" element={<TestOutScreen />} /></Routes>
  </MemoryRouter>);
  const { unmount } = openTest();
  fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu kiểm tra' }));
  fireEvent.click(screen.getByRole('button', { name: 'Kết thúc thử' }));
  expect(screen.getByRole('status').textContent).toContain('Chưa trả lời đủ câu');
  expect(progressStore.getState().testedOut).toEqual({});
  expect(totalXp(progressStore.getState().xpByDay)).toBe(0);
  fake.outcome = { total: 10, firstTryCorrect: 8, accuracy: 0.8, mistakes: [], skipped: 0, pending: 0, pendingSpeak: 0, weakTones: [] };
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
  fireEvent.click(screen.getByRole('button', { name: 'Kết thúc thử' }));
  expect(await screen.findByText(/Đạt 80%.*\+30 XP/)).toBeTruthy();
  expect(Object.keys(progressStore.getState().testedOut)).toEqual(['u1']);
  expect(progressStore.getState().lessons).toEqual({});
  expect(totalXp(progressStore.getState().xpByDay)).toBe(30);

  const firstPass = progressStore.getState().testedOut.u1;
  unmount();
  openTest();
  fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu kiểm tra' }));
  fireEvent.click(screen.getByRole('button', { name: 'Kết thúc thử' }));
  expect(await screen.findByText(/Đạt 80%.*đã nhận XP.*lần vượt trước/)).toBeTruthy();
  expect(screen.queryByText(/\+30 XP/)).toBeNull();
  expect(progressStore.getState().testedOut.u1).toBe(firstPass);
  expect(totalXp(progressStore.getState().xpByDay)).toBe(30);
});

it('câu nghe bỏ qua: chưa đạt cũng chưa trượt, không kêu âm sai; bấm làm nốt thì vào lại phiên', () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  fake.outcome = { total: 7, firstTryCorrect: 7, accuracy: 1, mistakes: [], skipped: 0, pending: 3, pendingSpeak: 0, weakTones: [] };
  render(<MemoryRouter initialEntries={['/kiem-tra/u1']}>
    <Routes><Route path="/kiem-tra/:unitId" element={<TestOutScreen />} /></Routes>
  </MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu kiểm tra' }));
  fireEvent.click(screen.getByRole('button', { name: 'Kết thúc thử' }));
  expect(screen.getByRole('status').textContent).toContain('Còn 3 câu nghe chưa làm');
  expect(screen.getByRole('link', { name: 'Mở Cài đặt học' }).getAttribute('href')).toBe('/cai-dat/hoc');
  expect(screen.queryByText(/Lần này đúng/)).toBeNull();
  expect(progressStore.getState().testedOut).toEqual({});
  fireEvent.click(screen.getByRole('button', { name: 'Làm nốt ngay' }));
  expect(screen.getByRole('button', { name: 'Kết thúc thử' })).toBeTruthy();
});

it('câu nghe/nói đã tắt trong Cài đặt không tính vào đề: làm đúng hết phần còn lại là vượt', async () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  const count = questionCount(getCourse().units.find((unit) => unit.id === 'u1')!.testOut);
  fake.outcome = { total: count - 1, firstTryCorrect: count - 1, accuracy: 1, mistakes: [], skipped: 1, pending: 0, pendingSpeak: 0, weakTones: [] };
  render(<MemoryRouter initialEntries={['/kiem-tra/u1']}>
    <Routes><Route path="/kiem-tra/:unitId" element={<TestOutScreen />} /></Routes>
  </MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu kiểm tra' }));
  fireEvent.click(screen.getByRole('button', { name: 'Kết thúc thử' }));
  expect(await screen.findByText(/Đạt 100%/)).toBeTruthy();
  expect(Object.keys(progressStore.getState().testedOut)).toEqual(['u1']);
});

it('mọi câu của bài kiểm tra đang tắt trong Cài đặt: nói rõ lý do và dẫn tới Cài đặt', async () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  const count = questionCount(getCourse().units.find((unit) => unit.id === 'u1')!.testOut);
  fake.outcome = { total: 0, firstTryCorrect: 0, accuracy: 0, mistakes: [], skipped: count, pending: 0, pendingSpeak: 0, weakTones: [] };
  render(<MemoryRouter initialEntries={['/kiem-tra/u1']}>
    <Routes><Route path="/kiem-tra/:unitId" element={<TestOutScreen />} /></Routes>
  </MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu kiểm tra' }));
  fireEvent.click(screen.getByRole('button', { name: 'Kết thúc thử' }));
  expect(await screen.findByText(/đang tắt trong Cài đặt học/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Mở Cài đặt học' })).toBeTruthy();
});
