const mockLocked = jest.fn();
jest.mock('@vietlearning/api-client/config', () => ({
  gatewayConfig: () => ({ baseUrl: 'https://thu.test', appBuild: 117, timeoutMs: 15_000, onAccountLocked: mockLocked }),
}));
jest.mock('@vietlearning/api-client', () => ({
  GatewayRequestError: class extends Error {
    kind; status; code;
    constructor(...args: [string, string, number?, string?]) {
      super(args[1]);
      this.kind = args[0];
      this.status = args[2];
      this.code = args[3];
    }
  },
  kindForStatus: (status: number) => (status === 401 ? 'unauthorized' : 'server'),
}));
import { uploadFeedback } from '../src/more/uploadFeedback';

const ack = JSON.stringify({ id: '33333333-3333-4333-8333-333333333333' });
let answers: Array<{ status: number; text: string } | 'offline' | 'hang'>;
let sent: FakeXhr[];
class FakeXhr {
  headers: Record<string, string> = {};
  upload: { onprogress?(event: object): void } = {};
  timeout = 0; status = 0; responseText = ''; url = '';
  onload?(): void; onerror?(): void; onabort?(): void;
  open(_method: string, url: string) { this.url = url; }
  setRequestHeader(name: string, value: string) { this.headers[name] = value; }
  abort() { this.onabort?.(); }
  send() {
    sent.push(this);
    const answer = answers.shift()!;
    if (answer === 'hang') return;
    if (answer === 'offline') { this.onerror?.(); return; }
    this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 });
    Object.assign(this, { status: answer.status, responseText: answer.text });
    this.onload?.();
  }
}
const original = globalThis.XMLHttpRequest;
const getToken = jest.fn(async (rejected?: string) => (rejected ? 'moi' : 'cu'));
const onProgress = jest.fn();
const upload = (signal = new AbortController().signal) => uploadFeedback({} as FormData, { signal, getToken, onProgress });

beforeEach(() => {
  jest.clearAllMocks();
  sent = [];
  (globalThis as { XMLHttpRequest: unknown }).XMLHttpRequest = FakeXhr;
});
afterAll(() => { globalThis.XMLHttpRequest = original; });

test('hạn tải lên 5 phút, báo phần trăm, 401 thì làm mới phiên rồi gửi lại đúng một lần', async () => {
  answers = [{ status: 401, text: '{}' }, { status: 201, text: ack }];
  await upload();
  expect(sent.map(xhr => xhr.headers.Authorization)).toEqual(['Bearer cu', 'Bearer moi']);
  expect(sent[0].url).toBe('https://thu.test/v1/feedback');
  expect(sent[0].timeout).toBe(300_000);
  expect(onProgress).toHaveBeenCalledWith(0.5);
  answers = [{ status: 401, text: '{}' }, { status: 401, text: '{}' }];
  await expect(upload()).rejects.toMatchObject({ kind: 'unauthorized' });
});

test('giữ mã lỗi của Gateway, báo khóa tài khoản, mất mạng và hủy giữa chừng', async () => {
  answers = [{ status: 507, text: '{"error":"storage_full"}' }];
  await expect(upload()).rejects.toMatchObject({ code: 'storage_full' });
  answers = [{ status: 403, text: '{"error":"account_locked"}' }];
  await expect(upload()).rejects.toMatchObject({ code: 'account_locked' });
  expect(mockLocked).toHaveBeenCalledTimes(1);
  answers = ['offline'];
  await expect(upload()).rejects.toMatchObject({ kind: 'offline' });
  answers = ['hang'];
  const controller = new AbortController();
  const pending = upload(controller.signal);
  await Promise.resolve();
  controller.abort();
  await expect(pending).rejects.toThrow('Đã hủy');
});
