import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BottomSheet } from './BottomSheet';

afterEach(cleanup);

describe('BottomSheet', () => {
  it('đóng bằng Esc hoặc bấm nền mờ, bấm trong bảng thì không đóng', () => {
    const onClose = vi.fn();
    render(
      <BottomSheet label="Bảng thử" title="Bảng thử" onClose={onClose}>
        <p>Nội dung</p>
      </BottomSheet>
    );
    const dialog = screen.getByRole('dialog', { name: 'Bảng thử' });
    expect(document.activeElement).toBe(dialog);
    fireEvent.click(screen.getByText('Nội dung'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
