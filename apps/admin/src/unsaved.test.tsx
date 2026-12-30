import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from './i18n.js';
import { UnsavedChangesProvider, useUnsaved, useUnsavedFlag } from './unsaved.js';

function Harness({ dirty, scope = 'content', action }: {
  dirty: boolean;
  scope?: 'default' | 'content' | 'course' | 'unit' | 'settings';
  action(): void;
}) {
  useUnsavedFlag(dirty, scope);
  const { confirmDiscard } = useUnsaved();
  return (
    <>
      <button type="button" onClick={() => confirmDiscard(action)}>Rời toàn trang</button>
      <button type="button" onClick={() => confirmDiscard(action, 'unit')}>Đổi chủ đề</button>
    </>
  );
}

describe('UnsavedChangesProvider', () => {
  it('không hỏi và không chặn beforeunload khi chưa có thay đổi', () => {
    const action = vi.fn();
    render(
      <I18nProvider initial="vi">
        <UnsavedChangesProvider>
          <Harness dirty={false} action={action} />
        </UnsavedChangesProvider>
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Rời toàn trang' }));
    expect(action).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();

    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('hỏi Ở lại / Bỏ thay đổi khi còn chữ chưa lưu và chặn beforeunload', () => {
    const action = vi.fn();
    const { rerender } = render(
      <I18nProvider initial="vi">
        <UnsavedChangesProvider>
          <Harness dirty={true} scope="course" action={action} />
        </UnsavedChangesProvider>
      </I18nProvider>,
    );

    // Phạm vi 'course' không chặn chuyển 'unit'
    fireEvent.click(screen.getByRole('button', { name: 'Đổi chủ đề' }));
    expect(action).toHaveBeenCalledTimes(1);
    action.mockClear();

    // Rời toàn trang thì hỏi
    fireEvent.click(screen.getByRole('button', { name: 'Rời toàn trang' }));
    expect(screen.getByRole('dialog', { name: 'Bỏ thay đổi chưa lưu?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ở lại' }));
    expect(action).not.toHaveBeenCalled();

    const blocked = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(blocked);
    expect(blocked.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Rời toàn trang' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ thay đổi' }));
    expect(action).toHaveBeenCalledTimes(1);

    // Sau khi hết thay đổi, beforeunload không chặn nữa
    rerender(
      <I18nProvider initial="vi">
        <UnsavedChangesProvider>
          <Harness dirty={false} scope="course" action={action} />
        </UnsavedChangesProvider>
      </I18nProvider>,
    );
    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
  });
});
