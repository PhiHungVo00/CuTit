import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../i18n';
import type { ContentApi, ItemSummary } from './api';
import { ReferenceInput } from './ReferenceInput';

afterEach(cleanup);

function makeItem(index: number): ItemSummary {
  return {
    id: `dp-${index}`,
    kind: 'dialect_entry',
    rev: 1,
    status: 'approved',
    origin: 'seed',
    label: `Từ ${index}`,
    editedAt: '2026-12-27T00:00:00.000Z',
    deprecated: false,
    hasApproved: true,
  };
}

describe('ReferenceInput approvedOnly', () => {
  it('giới hạn số trang và lượt tải chi tiết mỗi lần mở danh sách', async () => {
    const items = Array.from({ length: 80 }, (_, i) => makeItem(i));
    const list = vi.fn(async ({ offset = 0 }: { offset?: number } = {}) => ({
      items: items.slice(offset, offset + 8),
      total: items.length,
    }));
    const detail = vi.fn(async (id: string) => ({
      current: {
        id, kind: 'dialect_entry' as const, rev: 1, status: 'approved' as const, origin: 'seed' as const,
        hash: 'a'.repeat(64), doc: { north: id, south: id }, editedByShort: null,
        editedAt: '2026-12-27T00:00:00.000Z', reviewedByShort: null, reviewedAt: null,
        rejectReason: null, deprecated: false,
      },
      approved: {
        id, kind: 'dialect_entry' as const, rev: 1, status: 'approved' as const, origin: 'seed' as const,
        hash: 'a'.repeat(64), doc: { north: id, south: id }, editedByShort: null,
        editedAt: '2026-12-27T00:00:00.000Z', reviewedByShort: null, reviewedAt: null,
        rejectReason: null, deprecated: false,
      },
      revisions: [],
    }));
    const api = {
      list: list as unknown as ContentApi['list'], detail, create: vi.fn(), update: vi.fn(), transition: vi.fn(), deprecate: vi.fn(),
      searchFluent: vi.fn(), createFluent: vi.fn(), uploadImage: vi.fn(), previewMedia: vi.fn(),
      audio: { list: vi.fn(), upload: vi.fn(), review: vi.fn(), synthesize: vi.fn(), preview: vi.fn() },
    } satisfies ContentApi;

    render(
      <I18nProvider initial="vi">
        <ReferenceInput api={api} kinds="dialect_entry" label="cặp từ" approvedOnly dialectRegion="south" onChange={vi.fn()} />
      </I18nProvider>,
    );

    fireEvent.focus(screen.getByRole('searchbox'));
    await waitFor(() => expect(screen.getByText('Chưa tìm thấy mục phù hợp.')).toBeTruthy());
    expect(list.mock.calls.length).toBeLessThanOrEqual(3);
    expect(detail.mock.calls.length).toBeLessThanOrEqual(12);
  });
});
