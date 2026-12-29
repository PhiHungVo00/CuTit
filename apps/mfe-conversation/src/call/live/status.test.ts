import { expect, it, vi } from 'vitest';
import { request } from '@vietlearning/api-client';
import { getLiveStatus } from './status';

vi.mock('@vietlearning/api-client', () => ({ request: vi.fn() }));

it('reads status via the Gateway and falls back to disabled', async () => {
  const status = { enabled: true, remainingSeconds: 100, maxCallSeconds: 300 };
  vi.mocked(request).mockResolvedValueOnce(status).mockRejectedValueOnce(new Error());
  expect(await getLiveStatus()).toEqual(status);
  expect(request).toHaveBeenCalledWith('/v1/live/status', expect.objectContaining({ method: 'GET' }));
  expect(await getLiveStatus()).toEqual({ enabled: false, remainingSeconds: 0, maxCallSeconds: 0 });
});
