import type { RequestTokenProvider } from '@vietlearning/api-client';

const mockRequest = jest.fn();
jest.mock('@vietlearning/api-client', () => ({ request: (...args: unknown[]) => mockRequest(...args) }));
jest.mock('react-native', () => ({ NativeModules: {}, Platform: { OS: 'android' }, PermissionsAndroid: {} }));
import { uploadChatAttachment } from '../src/friends/mediaPicker';

class TestFormData {
  parts: Array<[string, unknown]> = [];
  append(name: string, value: unknown) { this.parts.push([name, value]); }
}
const originalFormData = globalThis.FormData;
beforeEach(() => {
  mockRequest.mockReset().mockResolvedValue({ attachmentId: 'test-id' });
  (globalThis as unknown as { FormData: typeof TestFormData }).FormData = TestFormData;
});
afterEach(() => { globalThis.FormData = originalFormData; });

test('image upload passes mandatory bound token callback/signal and keeps meta before file', async () => {
  const getToken: RequestTokenProvider = jest.fn(async (rejected?: string) => rejected ? 'refreshed-test' : 'initial-test');
  const controller = new AbortController();
  await expect(uploadChatAttachment('c1', {
    uri: 'file:///test/image.jpg', name: 'image.jpg', type: 'image/jpeg', width: 40, height: 30, size: 100,
  }, 'image', controller.signal, getToken)).resolves.toBe('test-id');
  const [url, options] = mockRequest.mock.calls[0];
  expect(url).toBe('/v1/chat/attachments');
  expect(options.getToken).toBe(getToken);
  expect(options.signal).toBe(controller.signal);
  expect(options.body.parts).toEqual([
    ['meta', JSON.stringify({ cid: 'c1', width: 40, height: 30 })],
    ['file', { uri: 'file:///test/image.jpg', name: 'image.jpg', type: 'image/jpeg' }],
  ]);
  await expect(options.getToken('rejected')).resolves.toBe('refreshed-test');
});

test('voice upload keeps existing duration and waveform metadata with same bound provider', async () => {
  const getToken = jest.fn(async () => 'test-token');
  const signal = new AbortController().signal;
  await uploadChatAttachment('c2', {
    uri: 'file:///test/voice.mp4', name: 'voice.mp4', type: 'audio/mp4', durationMs: 1050.4, waveform: [0.2, 0.5], size: 100,
  }, 'voice', signal, getToken);
  const options = mockRequest.mock.calls[0][1];
  expect(options.getToken).toBe(getToken);
  expect(options.signal).toBe(signal);
  expect(options.body.parts[0]).toEqual(['meta', JSON.stringify({ cid: 'c2', durationMs: 1050, waveform: [0.2, 0.5] })]);
});
