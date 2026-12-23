import { afterEach, expect, test, vi } from 'vitest';
import { learnerStore } from '@vietlearning/state';
import { assessOnGateway } from './useSentenceRecorder';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@vietlearning/api-client', () => ({ request }));

afterEach(() => {
  request.mockReset();
  learnerStore.getState().revokeConsent('voice');
});

test.each([
  { consented: true, expected: '4' },
  { consented: false, expected: null }
])('assessment sends the expected consent version when consented=$consented', async ({ consented, expected }) => {
  if (consented) learnerStore.getState().giveConsent('voice');
  else learnerStore.getState().revokeConsent('voice');

  await assessOnGateway(new ArrayBuffer(48), 'xin chào', new AbortController().signal);
  expect(request).toHaveBeenCalledWith('/v1/speech/assess', expect.objectContaining({ body: expect.any(FormData) }));
  expect(request.mock.calls[0][1].body.get('voiceConsent')).toBe(expected);
});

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
