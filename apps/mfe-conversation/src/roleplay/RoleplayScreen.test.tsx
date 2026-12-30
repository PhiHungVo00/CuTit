import '../chat/chatOwner.fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BUNDLED, ROLEPLAY_SCENARIOS, setContentSource } from '@vietlearning/content';
import { EventBus } from '@vietlearning/shared';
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
afterEach(() => {
  cleanup();
  setContentSource(BUNDLED);
});

describe('M7 RoleplayScreen', () => {
  it('nhận kịch bản đã phát hành khi gói nội dung được áp dụng', () => {
    show();
    const scenario = { ...ROLEPLAY_SCENARIOS[0], title: 'Kịch bản đã phát hành' };
    act(() => {
      setContentSource({ ...BUNDLED, roleplayScenarios: [scenario] });
      EventBus.getInstance().emit('content:updated', undefined);
    });
    expect(screen.getByRole('button', { name: /Kịch bản đã phát hành/ })).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(ROLEPLAY_SCENARIOS.length);
  });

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
