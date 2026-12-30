import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { request } from '@vietlearning/api-client';
import ChatSetup from './ChatSetup';

vi.mock('@vietlearning/api-client', () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const show = () => render(<MemoryRouter><ChatSetup /></MemoryRouter>);

beforeEach(() => {
  api.mockReset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(() => {
  cleanup();
  learnerStore.getState().reset();
});

it.each(['guest', 'no_handle'])('còn thiếu bước (%s) ⇒ dẫn tới Tin nhắn', async (ineligible) => {
  api.mockResolvedValue({ chatAvailable: true, ineligible });
  show();
  expect((await screen.findByRole('link', { name: 'Bật nhắn tin' })).getAttribute('href')).toBe('/tin-nhan');
});

it.each([
  ['đã đủ', { chatAvailable: true, ineligible: null }],
  ['bị khóa chat (không phải bước tự làm được)', { chatAvailable: true, ineligible: 'restricted' }],
  ['máy chủ tắt chat', { chatAvailable: false, ineligible: 'no_handle' }]
])('%s ⇒ không nhắc', async (_name, me) => {
  api.mockResolvedValue(me);
  show();
  await waitFor(() => expect(api).toHaveBeenCalled());
  await Promise.resolve();
  expect(screen.queryByRole('link')).toBeNull();
});

it('lỗi mạng ⇒ im lặng', async () => {
  api.mockRejectedValue({ kind: 'offline' });
  show();
  await waitFor(() => expect(api).toHaveBeenCalled());
  expect(screen.queryByRole('link')).toBeNull();
});
