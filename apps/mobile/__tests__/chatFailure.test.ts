import { GatewayRequestError } from '@vietlearning/api-client';
import { chatFailure } from '../src/chat/chatFailure';

let mockLang: 'vi' | 'en' = 'vi';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: mockLang, reducedMotion: false }),
  getDeviceSettings: () => ({ uiLanguage: mockLang, reducedMotion: false }),
  updateDeviceSettings: jest.fn(async () => undefined),
  useReduceMotion: () => false,
}));

beforeEach(() => {
  mockLang = 'vi';
});

test.each(['account_merged', 'signed_out'])(
  'unauthorized với mã %s yêu cầu đăng nhập lại (vi/en) và không cho thử lại',
  code => {
    const err = new GatewayRequestError('unauthorized', 'blocked', 401, code);

    expect(chatFailure(err)).toEqual({
      text: 'Bạn cần đăng nhập lại để trò chuyện tiếp (mở Hồ sơ, chọn Đăng nhập).',
      retry: false,
    });

    mockLang = 'en';
    expect(chatFailure(err)).toEqual({
      text: 'Please sign in again to keep chatting (open Profile, choose Sign in).',
      retry: false,
    });
  },
);

test.each([undefined, 'invalid_token', 'account_upgraded', 'account_deleted'])(
  'unauthorized với mã khác (%s) giữ nguyên hành vi cũ',
  code => {
    const err = new GatewayRequestError('unauthorized', 'unauth', 401, code);

    expect(chatFailure(err)).toEqual({
      text: 'Phiên đăng nhập chưa sẵn sàng. Thử lại nhé.',
      retry: true,
    });

    mockLang = 'en';
    expect(chatFailure(err)).toEqual({
      text: 'Your session isn’t ready yet. Please try again.',
      retry: true,
    });
  },
);

test.each(['account_merged', 'signed_out'])(
  'mã %s nhưng không phải unauthorized vẫn rơi về lỗi chung',
  code => {
    const err = new GatewayRequestError('server', 'err', 500, code);

    expect(chatFailure(err)).toEqual({
      text: 'Có lỗi xảy ra. Vui lòng thử lại.',
      retry: true,
    });
  },
);
