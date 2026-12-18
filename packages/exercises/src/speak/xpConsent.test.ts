import { expect, test, vi } from 'vitest';
import { learnerStore } from '@vietlearning/state';
import { assessOnGateway } from './useSentenceRecorder';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@vietlearning/api-client', () => ({ request }));

test('no XP voice request after non-acceptance or revocation, even if the ticket hint is gone', async () => {
  const wav = new ArrayBuffer(48);
  const signal = new AbortController().signal;
  learnerStore.getState().revokeConsent('voice');
  await expect(assessOnGateway(wav, 'xin chào', signal, undefined, true)).rejects.toMatchObject({ name: 'AbortError' });
  learnerStore.getState().giveConsent('voice');
  learnerStore.getState().revokeConsent('voice');
  await expect(assessOnGateway(wav, 'xin chào', signal, undefined, true)).rejects.toMatchObject({ name: 'AbortError' });
  expect(request).not.toHaveBeenCalled();
});
