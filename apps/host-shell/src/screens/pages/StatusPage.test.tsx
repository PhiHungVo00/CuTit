// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkStatus } from './statusCheck';
import StatusPage from './StatusPage';

vi.mock('./statusCheck', () => ({ checkStatus: vi.fn() }));
afterEach(cleanup);
const open = () => render(<MemoryRouter><StatusPage /></MemoryRouter>);
// jsdom để ngôn ngữ mặc định là tiếng Anh

describe('dòng kết luận của trang tình trạng', () => {
  it.each([
    [{ server: 'up', db: 'up' }, 'Everything is working'],
    [{ server: 'up', db: 'down' }, 'Something is down'],
    [{ server: 'up', db: 'unknown' }, 'Not everything could be checked']
  ] as const)('%o', async (status, text) => {
    vi.mocked(checkStatus).mockResolvedValue(status);
    open();
    expect(await screen.findByText(text)).toBeTruthy();
  });
});
