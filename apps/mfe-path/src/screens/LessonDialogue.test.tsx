import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { getCourse, type Dialogue } from '@vietlearning/content';
import { learnerStore } from '@vietlearning/state';
import LessonDialogue from './LessonDialogue';

vi.mock('@vietlearning/shared/audio', () => ({ playSfx: vi.fn() }));

afterEach(cleanup);

const unit = getCourse().units.find((entry) => entry.lessons.some((lesson) => lesson.roleplay))!;
const lesson = unit.lessons.find((entry) => entry.roleplay)!;
const dialogue: Dialogue = {
  id: 'test-dialogue',
  unit: unit.id,
  aiScenarioId: 'test-scenario',
  title: 'Tiêu đề tình huống',
  titleEn: 'Dialogue title',
  reviewed: false,
  start: 'start',
  nodes: [{
    id: 'start',
    cutit: 'Bạn chào thế nào?',
    cutitEn: 'How do you say hello?',
    options: [
      { text: 'Xin chào', textEn: 'Hello', next: 'end-ok' },
      { text: 'Hừ', textEn: 'Hmph', next: 'end-retry' }
    ]
  }]
};

it.each([
  { language: 'vi', close: 'Đóng bài học', next: 'Tiếp →', retry: 'Làm lại', summary: 'Xem tổng kết' },
  { language: 'en', close: 'Close lesson', next: 'Next →', retry: 'Try again', summary: 'See summary' }
] as const)('giữ tiêu đề và nút đóng ở mọi trạng thái ($language)', ({ language, close, next, retry, summary }) => {
  learnerStore.getState().setPreferences({ uiLanguage: language, dialect: 'north' });
  const onDone = vi.fn();
  const onSeeSummary = vi.fn();
  const { container } = render(
    <MemoryRouter initialEntries={['/bai-hoc/test']}>
      <Routes>
        <Route path="/bai-hoc/test" element={<LessonDialogue dialogue={dialogue} lesson={lesson} onDone={onDone} onSeeSummary={onSeeSummary} />} />
        <Route path="/" element={<div data-testid="path" />} />
      </Routes>
    </MemoryRouter>
  );

  const assertHeader = () => {
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.id).toBe('view-title');
    expect(heading.textContent).toBe(language === 'vi' ? lesson.title : lesson.titleEn);
    expect(heading.closest('header.app-head')?.querySelector('.eyebrow')?.textContent)
      .toBe(language === 'vi' ? unit.title : unit.titleEn);
    expect(container.querySelector('header.app-head .ct-scene')).not.toBeNull();
    const back = screen.getByRole('button', { name: close });
    expect(back.className).toBe('quiet');
    expect(back.closest('section.q-card.card.lesson-paper .q-top')).not.toBeNull();
    expect(back.querySelector('[aria-hidden="true"]')?.textContent).toBe('←');
    expect(screen.queryByRole('heading', { name: language === 'vi' ? dialogue.title : dialogue.titleEn })).toBeNull();
  };
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

  assertHeader();
  click(/^Hừ/);
  click(next);
  assertHeader();
  click(retry);
  click(/^Xin chào/);
  click(next);
  expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ firstTryCorrect: 10, accuracy: 1 }));
  assertHeader();
  expect(screen.getByText(language === 'vi' ? /^Nội dung bản nháp/ : /^Draft content/)).toBeTruthy();
  click(summary);
  expect(onSeeSummary).toHaveBeenCalledOnce();
  click(close);
  expect(screen.getByTestId('path')).toBeTruthy();
});
