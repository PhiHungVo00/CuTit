import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ROLEPLAY_SCENARIOS } from '@vietlearning/content';
import { learnerStore } from '@vietlearning/state';
import { RoleplayScreen } from './RoleplayScreen';

const show = () =>
  render(
    <MemoryRouter>
      <RoleplayScreen />
    </MemoryRouter>
  );

beforeEach(() => {
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(cleanup);

describe('M7 RoleplayScreen', () => {
  it('shows each real scenario’s first task before the learner enters it', () => {
    show();

    const cards = screen.getAllByRole('button');
    expect(cards).toHaveLength(ROLEPLAY_SCENARIOS.length);
    ROLEPLAY_SCENARIOS.forEach((scenario, i) => {
      expect(cards[i].textContent).toContain(`Bắt đầu bằng: ${scenario.tasks[0]}`);
    });
  });

  it('uses the translated first task when the UI language is English', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    show();

    const cards = screen.getAllByRole('button');
    ROLEPLAY_SCENARIOS.forEach((scenario, i) => {
      expect(cards[i].textContent).toContain(`Start with: ${scenario.tasksEn[0]}`);
    });
  });
});
