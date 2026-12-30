import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { DrillScreen } from './DrillScreen';

vi.mock('@vietlearning/shared/audio', () => ({ playSfx: vi.fn(), haptic: vi.fn() }));
vi.mock('@vietlearning/native', () => ({ getDeviceSpeech: () => ({ speak: vi.fn(async () => undefined) }) }));
vi.mock('./generateDrills', () => ({ generateSession: () => [
  { key: 'm1', type: 'match', prompt: 'Ghép từ', pairs: [{ left: 'mì chính', right: 'bột ngọt' }, { left: 'dứa', right: 'thơm' }] }
] }));

beforeEach(() => {
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(cleanup);

describe('Ghép từ', () => {
  it('đánh dấu rõ hai ô đúng, không đánh dấu ô chưa ghép hoặc ghép sai', () => {
    render(<MemoryRouter><DrillScreen /></MemoryRouter>);
    const north = screen.getByRole('group', { name: 'Miền Bắc' });
    const south = screen.getByRole('group', { name: 'Miền Nam' });
    const mì = within(north).getByRole('button', { name: 'mì chính' }) as HTMLButtonElement;
    const dứa = within(north).getByRole('button', { name: 'dứa' }) as HTMLButtonElement;
    const ngọt = within(south).getByRole('button', { name: 'bột ngọt' }) as HTMLButtonElement;
    const thơm = within(south).getByRole('button', { name: 'thơm' }) as HTMLButtonElement;
    expect(ngọt.disabled).toBe(true);
    fireEvent.click(mì); fireEvent.click(thơm);
    expect(screen.getByText('Ghép sai 1 lần')).toBeTruthy();
    expect(screen.queryByText('✓')).toBeNull();
    fireEvent.click(mì); fireEvent.click(ngọt);
    expect(mì.disabled && ngọt.disabled).toBe(true);
    expect(mì.getAttribute('aria-label')).toBe('mì chính, đã ghép đúng');
    expect(ngọt.getAttribute('aria-label')).toBe('bột ngọt, đã ghép đúng');
    expect(screen.getAllByText('✓')).toHaveLength(2);
    expect(dứa.disabled).toBe(false);
    expect(dứa.getAttribute('data-result')).toBeNull();
    expect(screen.queryByRole('button', { name: /Tiếp/ })).toBeNull();
    fireEvent.click(dứa); fireEvent.click(thơm);
    expect(screen.getAllByText('✓')).toHaveLength(4);
    expect(screen.getByRole('button', { name: /Tiếp/ })).toBeTruthy();
  });
});
