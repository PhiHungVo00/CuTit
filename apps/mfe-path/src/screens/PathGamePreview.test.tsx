import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import * as content from '@vietlearning/content';
import { learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { defaultVisible } from '../path/visibility';
import { PathHome } from './PathHome';
import PathGamePreview from './PathGamePreview';

const { getCourse, isIntroUnit } = content;

vi.mock('../motivation/reminders', () => ({ syncReminders: vi.fn(async () => undefined), startGoalWatch: vi.fn() }));

const show = (preview = true) =>
  render(<MemoryRouter>{preview ? <PathGamePreview /> : <PathHome />}</MemoryRouter>);

beforeEach(() => {
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  progressStore.getState().resetProgress();
});
afterEach(cleanup);

describe('Bản mẫu bản đồ Học', () => {
  it('vẽ tất cả bài hợp lệ của hai chương A1 đầu', () => {
    const { container } = show();
    expect(screen.getByRole('button', { name: 'Sổ tay' })).toBeTruthy();
    const expected = getCourse().units.filter((unit) => !isIntroUnit(unit)).slice(0, 2);
    expect(container.querySelectorAll('.game-chapter')).toHaveLength(2);
    expect([...container.querySelectorAll('[data-lesson]')].map((node) => node.getAttribute('data-lesson')))
      .toEqual(expected.flatMap(({ lessons }) => lessons.filter(defaultVisible).map(({ id }) => id)));
    expect(container.querySelectorAll('.game-chapter')[0]?.querySelectorAll('[data-lesson]').length).toBeGreaterThan(3);
    const names = expected.flatMap(({ lessons }) => lessons.filter(defaultVisible).map(({ title }) => title));
    expect([...container.querySelectorAll('[data-lesson] .game-plaque')].map((node) => node.textContent)).toEqual(names);
    expect(container.querySelector('[data-lesson] use[href="#cu-lock"]')).toBeNull();
    expect(screen.getAllByRole('link', { name: /^Học tiếp:/ })).toHaveLength(1);
    expect(screen.queryByText('Các chặng khác')).toBeNull();
    expect(screen.queryByText('Huy hiệu, tổng kết và nhắc học')).toBeNull();
  });

  it('dùng trạng thái không tìm thấy khi chưa có chương hợp lệ', () => {
    const stub = vi.spyOn(content, 'getCourse').mockReturnValue({ ...getCourse(), units: [] });
    try {
      show();
      expect(screen.getByRole('alert').textContent).toBe('Không tìm thấy bài học này.');
      expect(screen.queryByRole('button', { name: 'Sổ tay' })).toBeNull();
    } finally {
      stub.mockRestore();
    }
  });

  it('giữ lộ trình thường khi không mở bản thử', () => {
    show(false);
    expect(screen.getByRole('link', { name: /Bắt đầu bài đầu tiên/ })).toBeTruthy();
    expect(screen.getByText('Các chặng khác')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sổ tay' })).toBeNull();
  });

  it('mở mềm bài chưa đến lượt, không ghi điểm; Để sau và Escape trả focus', async () => {
    progressStore.getState().completeLesson('u1l1', { total: 8, firstTryCorrect: 8 });
    const xp = progressStore.getState().xpByDay;
    const { container } = show();
    await screen.findByRole('button', { name: 'Sổ tay' });
    expect(container.querySelector('[data-lesson="u1l1"]')?.getAttribute('data-state')).toBe('done');
    const now = screen.getByRole('button', { current: 'step' });
    expect(now.closest('[data-lesson]')?.getAttribute('data-lesson')).toBe('u1l2');
    fireEvent.click(now);
    expect(screen.getByRole('link', { name: 'Học +10 XP' }).getAttribute('href')).toBe('/bai-hoc/u1l2');
    expect(screen.getByText('XP cơ bản, chưa gồm thưởng.')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('link', { name: 'Học +10 XP' }), { key: 'Escape' });
    expect(document.activeElement).toBe(now);
    const locked = container.querySelector<HTMLButtonElement>('[data-lesson="u1l3"] button')!;
    fireEvent.click(locked);
    expect(screen.getByText('Học trước bài này?')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Vẫn học' }).getAttribute('href')).toBe('/bai-hoc/u1l3');
    fireEvent.click(screen.getByRole('button', { name: 'Để sau' }));
    expect(screen.queryByText('Học trước bài này?')).toBeNull();
    expect(document.activeElement).toBe(locked);
    expect(progressStore.getState().xpByDay).toBe(xp);
    expect(Object.keys(progressStore.getState().lessons)).toEqual(['u1l1']);
  });

  it('dịch Sổ tay, mục tiêu và giữ biển vào kiểm tra vượt chương', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    show();
    const book = await screen.findByRole('button', { name: 'Notebook' });
    fireEvent.click(book);
    const notebook = screen.getByRole('group', { name: 'Notebook' });
    expect(within(notebook).getAllByRole('link')[0]?.getAttribute('href')).toBe('/xung-ho');
    const notes = notebook.querySelector('details')!;
    notes.open = true;
    fireEvent(notes, new Event('toggle'));
    expect((await within(notebook).findByRole('link', { name: /Explore all dialects/ })).getAttribute('href')).toBe('/phuong-ngu');
    expect(screen.getByRole('progressbar', { name: /goal/i })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Review/ })).toBeNull();
    const jump = screen.getByRole('link', { name: 'Jump here' });
    expect(jump.getAttribute('href')).toBe('/kiem-tra/u1');
    expect(jump.closest('section')?.getAttribute('aria-labelledby')).toBe('game-chapter-u2');
  });

  it('chỉ hiện huy hiệu Ôn khi có thẻ đến hạn và không thưởng XP khi mở bản đồ', () => {
    const xp = progressStore.getState().xpByDay;
    learnerStore.getState().addCard({ itemRef: 'word:hello', front: 'xin chào', back: 'hello', source: 'drill' });
    show();
    expect(screen.getByRole('link', { name: 'Ôn: 1 thẻ đến hạn' }).getAttribute('href')).toBe('/on-tap');
    expect(progressStore.getState().xpByDay).toBe(xp);
  });
});
