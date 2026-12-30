import { configureGateway, GatewayRequestError } from '@vietlearning/api-client';
import { chatFailure } from '../src/chat/chatFailure';
import { readServiceStatus, serviceNoticeAt, serviceStatusSchema } from '../src/shell/serviceStatus';

jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => ({ uiLanguage: 'vi' }),
}));

const startsAt = '2026-12-27T21:00:00+07:00';
const endsAt = '2026-12-27T22:00:00+07:00';
const message = { vi: 'Bảo trì', en: 'Maintenance' };
const maintenance = { message, startsAt, endsAt };
const getToken = jest.fn(async () => 'private-session');

beforeEach(() => {
  getToken.mockClear();
  configureGateway({ baseUrl: 'http://gateway.test', getToken });
});

afterEach(() => jest.restoreAllMocks());

it('đọc Gateway cũ mà không tạo phiên khách hoặc gửi token', async () => {
  const fetcher = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true, json: async () => ({ checkAfterSec: 21_600, status: 'up_to_date' }),
  } as Response);

  await expect(readServiceStatus()).resolves.toEqual({
    aiPaused: false, maintenance: null, checkAfterSec: 21_600,
  });
  expect(fetcher).toHaveBeenCalledWith(
    'http://gateway.test/v1/app/version?channel=web&build=0',
    expect.objectContaining({ headers: { Accept: 'application/json' } }),
  );
  expect(getToken).not.toHaveBeenCalled();
});

it('nhận trường mới và bỏ qua trạng thái ép cập nhật của kênh web', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true, json: async () => ({ maintenance, aiPaused: true, status: 'update_required', future: 1 }),
  } as Response);

  const status = await readServiceStatus();
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  expect(serviceNoticeAt(status, start - 1)).toEqual({ maintenance: null, aiPaused: true, nextChange: start });
  expect(serviceNoticeAt(status, start)).toEqual({ maintenance: message, aiPaused: true, nextChange: end });
  expect(serviceNoticeAt(status, end)).toEqual({ maintenance: null, aiPaused: true, nextChange: null });
});

it('bỏ lịch sai và vẫn giữ trạng thái tạm ngưng AI', () => {
  expect(serviceStatusSchema.parse({
    maintenance: { ...maintenance, endsAt: startsAt },
    aiPaused: true,
    checkAfterSec: 1,
  })).toEqual({ maintenance: null, aiPaused: true, checkAfterSec: 21_600 });
});

it.each(['tutor_disabled', 'vision_disabled'])('hiển thị lý do khi Gateway trả %s', code => {
  expect(chatFailure(new GatewayRequestError('unavailable', '', 503, code))).toEqual({
    text: 'Tính năng AI đang tạm ngưng', retry: true,
  });
});
