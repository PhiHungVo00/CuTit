// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { learnerStore } from '@vietlearning/state';
import { App } from './App';
import { loaderOf } from './routes';
import { claimFirstGuidance } from './shell/welcomeFlag';

const imports = vi.hoisted(() => ({ incoming: vi.fn(), welcome: vi.fn(), studyBar: vi.fn() }));
vi.mock('./screens/hoc/PathHomeRoute', () => ({ default: () => <p>Bản đồ bài học</p> }));
vi.mock('./shell/IncomingCallHost', () => {
  imports.incoming();
  return { default: () => <p>Cuộc gọi đến</p> };
});
vi.mock('./shell/WelcomeSheet', () => {
  imports.welcome();
  return { default: () => <p>Chào bạn mới!</p> };
});
vi.mock('./shell/TabStudyBar', () => {
  imports.studyBar();
  return { default: () => <p>Tiến độ học</p> };
});

/** PerformanceObserver giả: chỉ bắn entry khi test gọi emit() */
class FakeObserver {
  static instances: FakeObserver[] = [];
  constructor(private readonly callback: PerformanceObserverCallback) {
    FakeObserver.instances.push(this);
  }
  observe() {}
  disconnect() {}
  emit(names: string[]) {
    const list = { getEntriesByType: () => names.map((name) => ({ name })) } as unknown as PerformanceObserverEntryList;
    this.callback(list, this as unknown as PerformanceObserver);
  }
}
const lastObserver = () => FakeObserver.instances[FakeObserver.instances.length - 1];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('khởi động App', () => {
  it('vẽ lộ trình trước khi nạp lại chào, cuộc gọi, thanh tiến độ nóng', async () => {
    learnerStore.getState().reset();
    localStorage.clear();
    const firstGuidance = await claimFirstGuidance();
    await loaderOf('/')!();
    vi.stubGlobal('scrollTo', vi.fn());
    FakeObserver.instances = [];
    vi.stubGlobal('PerformanceObserver', FakeObserver);
    render(
      <StrictMode>
        <MemoryRouter>
          <App firstGuidance={firstGuidance} />
        </MemoryRouter>
      </StrictMode>
    );

    expect(screen.getByText('Bản đồ bài học')).toBeTruthy();
    for (const load of Object.values(imports)) expect(load).not.toHaveBeenCalled();

    act(() => lastObserver().emit(['first-contentful-paint']));
    expect(await screen.findByText('Chào bạn mới!')).toBeTruthy();
    expect(await screen.findByText('Cuộc gọi đến')).toBeTruthy();
    expect(await screen.findByText('Tiến độ học')).toBeTruthy();
  });
});
