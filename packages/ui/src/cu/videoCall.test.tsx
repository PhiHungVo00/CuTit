// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useCallClock, useHideControls, usePipCorner } from './videoCall.js';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Pip() {
  const pip = usePipCorner();
  return <div data-testid="pip" {...pip} />;
}

describe('usePipCorner (ô hình của mình khi gọi video)', () => {
  it('mặc định góc trên phải; chạm nhẹ (không kéo) ⇒ sang góc kế tiếp', () => {
    render(<Pip />);
    const el = screen.getByTestId('pip');
    expect(el.className).toBe('pip');
    fireEvent.pointerDown(el, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(el, { clientX: 11, clientY: 10, pointerId: 1 });
    expect(el.className).toBe('pip b'); // dưới phải
  });

  it('kéo sang nửa trái-dưới màn hình ⇒ hút về góc dưới trái', () => {
    render(<Pip />);
    const el = screen.getByTestId('pip');
    el.getBoundingClientRect = () => ({ left: 10, top: window.innerHeight - 120, width: 90, height: 120 }) as DOMRect;
    fireEvent.pointerDown(el, { clientX: 300, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(el, { clientX: 60, clientY: 600, pointerId: 1 });
    expect(el.style.transform).toContain('translate(');
    fireEvent.pointerUp(el, { clientX: 60, clientY: 600, pointerId: 1 });
    expect(el.className).toBe('pip l b');
    expect(el.style.transform).toBe('');
  });
});

describe('useCallClock', () => {
  it('chưa nối máy ⇒ rỗng; nối rồi ⇒ đếm m:ss', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ on }) => useCallClock(on), { initialProps: { on: false } });
    expect(result.current).toBe('');
    rerender({ on: true });
    expect(result.current).toBe('0:00');
    act(() => void vi.advanceTimersByTime(65_000));
    expect(result.current).toBe('1:05');
  });
});

describe('useHideControls', () => {
  it('chạm vào hình ⇒ ẩn/hiện; chạm vào nút hay ô hình của mình ⇒ giữ nguyên', () => {
    const { result } = renderHook(() => useHideControls());
    const bg = document.createElement('div');
    const btn = document.createElement('button');
    const pip = document.createElement('div');
    pip.className = 'pip';
    act(() => result.current.onClick({ target: btn }));
    expect(result.current.off).toBe(false);
    act(() => result.current.onClick({ target: pip }));
    expect(result.current.off).toBe(false);
    act(() => result.current.onClick({ target: bg }));
    expect(result.current.off).toBe(true);
    act(() => result.current.onClick({ target: bg }));
    expect(result.current.off).toBe(false);
  });
});
