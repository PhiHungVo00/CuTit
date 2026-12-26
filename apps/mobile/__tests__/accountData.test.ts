import { clearAccountExports, shareAccountExport } from '../src/auth/accountExport';
import { deepLinkRoute } from '../src/shell/deepLink';

const mockDownload = jest.fn();
const mockShare = jest.fn();
const mockClear = jest.fn();
const mockInfo = jest.fn();
const mockGetUserToken = jest.fn();
const owner = { userId: 'owner', kind: 'account' };

jest.mock('react-native', () => ({
  NativeModules: {
    CuTitAccountExport: {
      download: (...args: unknown[]) => mockDownload(...args),
      share: (...args: unknown[]) => mockShare(...args),
      clear: () => mockClear(),
    },
  },
}));
jest.mock('../src/auth/session', () => ({
  session: {
    info: () => mockInfo(),
    getUserToken: (...args: unknown[]) => mockGetUserToken(...args),
  },
}));
jest.mock('@vietlearning/api-client', () => ({
  ...jest.requireActual('@vietlearning/api-client'),
  gatewayBaseUrl: () => 'https://gateway.example.test',
}));

beforeEach(() => {
  jest.resetAllMocks();
  mockInfo.mockResolvedValue(owner);
  mockGetUserToken.mockResolvedValue('first');
});

test('downloads as the existing user and shares only the native file ID after a 401 retry', async () => {
  mockGetUserToken.mockResolvedValueOnce('first').mockResolvedValueOnce('renewed');
  mockDownload.mockResolvedValueOnce({ status: 401 }).mockResolvedValueOnce({ status: 200, id: 'file-id' });
  await expect(shareAccountExport()).resolves.toBe(true);
  expect(mockGetUserToken.mock.calls).toEqual([[owner], [owner, 'first']]);
  expect(mockDownload.mock.calls).toEqual([
    ['https://gateway.example.test', 'first'],
    ['https://gateway.example.test', 'renewed'],
  ]);
  expect(mockShare.mock.calls).toEqual([['file-id']]);
});

test('skips export and token creation on a device with no session', async () => {
  mockInfo.mockResolvedValue(null);
  await expect(shareAccountExport()).resolves.toBe(false);
  expect(mockGetUserToken).not.toHaveBeenCalled();
  expect(mockDownload).not.toHaveBeenCalled();
});

test('deletion waits for the active download and prevents the share sheet from opening', async () => {
  let finish!: (result: { status: number; id: string }) => void;
  mockDownload.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const exporting = shareAccountExport();
  await new Promise<void>(resolve => setImmediate(resolve));
  const removing = clearAccountExports();
  finish({ status: 200, id: 'file-id' });
  await expect(exporting).resolves.toBe(false);
  await removing;
  expect(mockShare).not.toHaveBeenCalled();
  expect(mockClear).toHaveBeenCalledTimes(1);
});

test('maps valid social deep links and rejects extra segments and invalid IDs', () => {
  const id = '29c49c0f-bd75-4f49-8a11-8ca92ffbfa44';
  expect(deepLinkRoute(`becutit://call/${id}?kind=video`)).toBe(`/goi/${id}?video=1`);
  expect(deepLinkRoute(`becutit://chat/${id}`)).toBe(`/tin-nhan/${id}`);
  expect(deepLinkRoute('becutit://moi/ABCD-EFGH')).toBe('/moi/ABCD-EFGH');
  expect(deepLinkRoute(`becutit://chat/${id}/extra`)).toBeNull();
  expect(deepLinkRoute('becutit://call/not-a-uuid')).toBeNull();
});
