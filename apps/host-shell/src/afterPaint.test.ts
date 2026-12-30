// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { afterPaint } from '@vietlearning/shared';

/** PerformanceObserver giả: ghi lại callback + tùy chọn, bắn entry thủ công theo tên */
class FakeObserver {
  static instances: FakeObserver[] = [];
  options: PerformanceObserverInit | undefined;
  disconnected = false;
  constructor(private readonly callback: PerformanceObserverCallback) {
    FakeObserver.instances.push(this);
  }
  observe(options: PerformanceObserverInit) {
    this.options = options;
  }
  disconnect() {
    this.disconnected = true;
  }
  emit(names: string[]) {
    const list = { getEntriesByType: () => names.map((name) => ({ name })) } as unknown as PerformanceObserverEntryList;
    this.callback(list, this as unknown as PerformanceObserver);
  }
}

const lastObserver = () => FakeObserver.instances[FakeObserver.instances.length - 1];
const setVisibility = (value: string) =>
  Object.defineProperty(document, 'visibilityState', { value, configurable: true });

beforeEach(() => {
  FakeObserver.instances = [];
  vi.stubGlobal('PerformanceObserver', FakeObserver);
  vi.useFakeTimers();
  setVisibility('visible');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('afterPaint', () => {
  it('chạy khi có first-contentful-paint (buffered), đúng một lần', () => {
    const run = vi.fn();
    afterPaint(run);
    expect(lastObserver().options).toEqual({ type: 'paint', buffered: true });
    expect(run).not.toHaveBeenCalled();
    lastObserver().emit(['first-paint']);
    expect(run).not.toHaveBeenCalled();
    lastObserver().emit(['first-contentful-paint']);
    expect(run).toHaveBeenCalledTimes(1);
    expect(lastObserver().disconnected).toBe(true);
    lastObserver().emit(['first-contentful-paint']);
    vi.advanceTimersByTime(3000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('không có FCP thì hẹn giờ dự phòng 3000 ms', () => {
    const run = vi.fn();
    afterPaint(run);
    vi.advanceTimersByTime(2999);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('tab ẩn thì hẹn giờ 0 ms (tab ẩn không bao giờ vẽ frame)', () => {
    setVisibility('hidden');
    const run = vi.fn();
    afterPaint(run);
    vi.advanceTimersByTime(0);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('hủy trước khi chạy thì không bao giờ chạy', () => {
    const run = vi.fn();
    const cancel = afterPaint(run);
    cancel();
    expect(lastObserver().disconnected).toBe(true);
    lastObserver().emit(['first-contentful-paint']);
    vi.advanceTimersByTime(3000);
    expect(run).not.toHaveBeenCalled();
  });
});
