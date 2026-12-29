const mockPick = jest.fn();
const mockCleanup = jest.fn();
let mockModule: object | undefined = { pickVideoFile: () => mockPick(), cleanup: (uri: string) => mockCleanup(uri) };
jest.mock('react-native', () => ({ NativeModules: { get CuTitMediaPicker() { return mockModule; } } }));

type Mod = typeof import('../src/more/feedbackVideo');
const load = (): Mod => {
  let mod!: Mod;
  jest.isolateModules(() => { mod = require('../src/more/feedbackVideo'); });
  return mod;
};
const video = { uri: 'file:///c/cutit-video-1.mp4', name: 'video.mp4', type: 'video/mp4', size: 10, durationMs: 24_500 };

test('chọn video trả đúng tệp của máy, bấm hủy trả null, bỏ video thì xóa bản tạm', async () => {
  const mod = load();
  expect(mod.canPickFeedbackVideo).toBe(true);
  mockPick.mockResolvedValueOnce(video).mockResolvedValueOnce(null);
  expect(await mod.pickFeedbackVideo()).toEqual(video);
  expect(await mod.pickFeedbackVideo()).toBeNull();
  mod.dropFeedbackVideo(video);
  expect(mockCleanup).toHaveBeenCalledWith(video.uri);
});

test('lỗi của máy thành đúng câu của web', () => {
  const { feedbackVideoError, feedbackClock } = load();
  expect(feedbackVideoError({ code: 'E_VIDEO_BIG' })).toBe('fbErrVideoBig');
  expect(feedbackVideoError({ code: 'E_VIDEO_LONG' })).toBe('fbErrVideoLong');
  expect(feedbackVideoError(new Error('x'))).toBe('fbErrVideoRead');
  expect(feedbackClock(24_500)).toBe('0:24');
  expect(feedbackClock(60_000)).toBe('1:00');
});

test('bản app cũ chưa có bộ chọn video thì không hiện nút', () => {
  mockModule = { cleanup: () => undefined };
  expect(load().canPickFeedbackVideo).toBe(false);
});
