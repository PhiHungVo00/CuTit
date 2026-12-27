import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BUNDLED, setContentSource } from '@vietlearning/content';
import { EventBus } from '@vietlearning/shared';
import { learnerStore } from '@vietlearning/state';
import { SentenceBuilderScreen } from './SentenceBuilderScreen';

beforeEach(() => {
  setContentSource(BUNDLED);
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(() => {
  setContentSource(BUNDLED);
  cleanup();
});

function renderScreen() {
  render(
    <MemoryRouter>
      <SentenceBuilderScreen />
    </MemoryRouter>
  );
}

describe('M8 Ghép câu theo mẫu prototype', () => {
  it('shows the assembly title and the check button in Vietnamese', () => {
    renderScreen();
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Kiểm tra câu/ })).toBeTruthy();
  });

  it('offers word tiles to build the sentence', () => {
    renderScreen();
    expect(screen.getAllByRole('button').length).toBeGreaterThan(2);
  });

  it('renders in English too', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    renderScreen();
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy();
  });
});

describe('M8 điều hướng luyện tập', () => {
  it('shows an accessible visual position in the sentence queue', () => {
    render(
      <MemoryRouter>
        <SentenceBuilderScreen />
      </MemoryRouter>
    );

    const progress = screen.getByRole('progressbar', { name: 'Tiến độ phiên' });
    expect(progress.getAttribute('aria-valuemin')).toBe('0');
    expect(progress.getAttribute('aria-valuenow')).toBe('1');
    expect(Number(progress.getAttribute('aria-valuemax'))).toBeGreaterThan(1);
  });

  it('links back to practice in Vietnamese', () => {
    render(
      <MemoryRouter>
        <SentenceBuilderScreen />
      </MemoryRouter>
    );

    expect(screen.getByRole('link', { name: /Luyện tập/ }).getAttribute('href')).toBe('/luyen-tap-chung');
  });

  it('localizes the practice link in English', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    render(
      <MemoryRouter>
        <SentenceBuilderScreen />
      </MemoryRouter>
    );

    expect(screen.getByRole('link', { name: /Practice/ }).getAttribute('href')).toBe('/luyen-tap-chung');
  });

  it('includes published cs* sentences with showInBuilder and updates on content:updated', () => {
    const csShown = {
      id: 'cs900',
      level: 1,
      topic: 'Chào hỏi',
      tokens: [{ text: 'Chào', tag: 'V' }, { text: 'bác', tag: 'O' }],
      accepted: [[0, 1]],
      translation: 'Hello uncle.',
      reviewed: true,
      showInBuilder: true,
    };
    const csHidden = { ...csShown, id: 'cs901', translation: 'Hidden course sentence.', showInBuilder: undefined };

    renderScreen();
    const initialMax = Number(screen.getByRole('progressbar', { name: 'Tiến độ phiên' }).getAttribute('aria-valuemax'));

    act(() => {
      setContentSource({ ...BUNDLED, sentences: [csShown, csHidden] });
      EventBus.getInstance().emit('content:updated', undefined);
    });

    expect(initialMax).toBeGreaterThan(1);
    const updatedProgress = screen.getByRole('progressbar', { name: 'Tiến độ phiên' });
    expect(Number(updatedProgress.getAttribute('aria-valuemax'))).toBe(1);
    expect(screen.getByRole('heading', { level: 2, name: 'Hello uncle.' })).toBeTruthy();
    expect(screen.queryByText('Hidden course sentence.')).toBeNull();
  });

  it('renders safely when no sentences are enabled for the builder', () => {
    setContentSource({
      ...BUNDLED,
      sentences: BUNDLED.sentences.map((s) => ({ ...s, showInBuilder: false })),
    });
    renderScreen();
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy();
    expect(screen.queryByRole('progressbar', { name: 'Tiến độ phiên' })).toBeNull();
  });
});
