import { expect, it, vi } from 'vitest';
import { createAdminClient } from '@vietlearning/api-client/admin';
import { contentApi, contentError } from './api';
import { makeT } from '../i18n';

it('dùng phiên admin khi lưu và báo xung đột bản sửa', async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ accessToken: 'test-token', expiresIn: 600 }))
    .mockResolvedValueOnce(Response.json({ error: 'stale' }, { status: 409 }));
  const api = contentApi(createAdminClient('http://gw.test', { fetch: fetcher }));
  const baseHash = 'a'.repeat(64);
  const error = await api.update('w801', { vi: 'cà' }, 2, baseHash).catch((error: unknown) => error);
  expect(fetcher).toHaveBeenNthCalledWith(2, 'http://gw.test/admin/v1/content/items/w801', expect.objectContaining({
    method: 'PUT', headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
    body: JSON.stringify({ doc: { vi: 'cà' }, baseRev: 2, baseHash }),
  }));
  expect(contentError(makeT('vi'), error)).toContain('Tải bản mới nhất');
});
