// @vitest-environment jsdom
import { Suspense, type ComponentType, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { lazyScreen } from './routes';
import { ScreenErrorBoundary } from './components/ScreenErrorBoundary';

afterEach(cleanup);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const Fallback = () => <p role="status">khung chờ</p>;

describe('lazyScreen nhớ module đã tải (màn Học "/")', () => {
  it('chưa tải: hiện khung chờ rồi mới vẽ nội dung và truyền đủ props', async () => {
    const d = deferred<{ default: (p: { label: string }) => ReactElement }>();
    const { Component } = lazyScreen(() => d.promise);
    render(
      <Suspense fallback={<Fallback />}>
        <Component label="lộ trình" />
      </Suspense>
    );
    expect(screen.getByRole('status').textContent).toBe('khung chờ');
    d.resolve({ default: ({ label }) => <p>{label}</p> });
    expect((await screen.findByText('lộ trình')).textContent).toBe('lộ trình');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('đã tải: lần vẽ sau dựng thẳng nội dung, không qua khung chờ', async () => {
    const { Component } = lazyScreen(async () => ({ default: ({ id }: { id: string }) => <p>{id}</p> }));
    const first = render(
      <Suspense fallback={<Fallback />}>
        <Component id="có chờ" />
      </Suspense>
    );
    expect(await screen.findByText('có chờ')).toBeTruthy();
    first.unmount();
    render(
      <Suspense fallback={<Fallback />}>
        <Component id="vẽ thẳng" />
      </Suspense>
    );
    expect(screen.getByText('vẽ thẳng')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('chunk lỗi: không trắng màn, khung báo lỗi như cũ', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { Component } = lazyScreen(
      (): Promise<{ default: ComponentType }> => Promise.reject(new Error('Failed to fetch dynamically imported module'))
    );
    render(
      <MemoryRouter>
        <ScreenErrorBoundary resetKey="/">
          <Suspense fallback={<Fallback />}>
            <Component />
          </Suspense>
        </ScreenErrorBoundary>
      </MemoryRouter>
    );
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Thử lại|Try again/i })).toBeTruthy();
  });
});
