import { request } from '@vietlearning/api-client';
import { LiveStatusResponseSchema } from '@vietlearning/contracts/api';

export async function getLiveStatus(signal?: AbortSignal) {
  try {
    return await request('/v1/live/status', { method: 'GET', schema: LiveStatusResponseSchema, signal });
  } catch {
    return { enabled: false, remainingSeconds: 0, maxCallSeconds: 0 };
  }
}
