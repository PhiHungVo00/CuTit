import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { SentenceBuilderScreen } from './SentenceBuilderScreen';

beforeEach(() => {
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(cleanup);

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
});
