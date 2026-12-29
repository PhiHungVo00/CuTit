import { GatewayRequestError, kindForStatus } from '@vietlearning/api-client';
import { gatewayConfig } from '@vietlearning/api-client/config';
import { FeedbackCreateResponseSchema } from '@vietlearning/contracts/api';
import { APP_BUILD_HEADER, APP_CHANNEL_HEADER } from '@vietlearning/contracts/api/appVersion';

/** Bằng `submitFeedback` của web: video 50 MB trên mạng yếu cần lâu hơn hạn 15 giây của lời gọi thường. */
const UPLOAD_TIMEOUT_MS = 5 * 60_000;

interface UploadOptions {
  signal: AbortSignal;
  getToken(rejected?: string): Promise<string>;
  onProgress(ratio: number): void;
}

function uploadOnce(form: FormData, token: string, { signal, onProgress }: UploadOptions) {
  return new Promise<{ status: number; text: string }>((resolve, reject) => {
    const { baseUrl, appBuild, appChannel } = gatewayConfig();
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    const settle = (finish: () => void) => () => { signal.removeEventListener('abort', abort); finish(); };
    xhr.open('POST', `${baseUrl}/v1/feedback`);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    if (appBuild !== undefined) xhr.setRequestHeader(APP_BUILD_HEADER, String(appBuild));
    if (appChannel) xhr.setRequestHeader(APP_CHANNEL_HEADER, appChannel);
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    xhr.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) onProgress(Math.min(1, event.loaded / event.total));
    };
    xhr.onload = settle(() => resolve({ status: xhr.status, text: xhr.responseText }));
    xhr.onerror = settle(() => reject(new GatewayRequestError('offline', 'Lỗi mạng')));
    xhr.ontimeout = settle(() => reject(new GatewayRequestError('timeout', 'Hết thời gian chờ')));
    xhr.onabort = settle(() => reject(new Error('Đã hủy')));
    signal.addEventListener('abort', abort);
    if (signal.aborted) return settle(() => reject(new Error('Đã hủy')))();
    xhr.send(form);
  });
}

function parseJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return undefined; }
}

/** Gửi góp ý có tệp, báo phần trăm tải lên; 401 thì làm mới phiên rồi gửi lại đúng một lần. */
export async function uploadFeedback(form: FormData, options: UploadOptions): Promise<void> {
  let token = await options.getToken();
  let answer = await uploadOnce(form, token, options);
  if (answer.status === 401) {
    token = await options.getToken(token);
    options.onProgress(0);
    answer = await uploadOnce(form, token, options);
  }
  const json = parseJson(answer.text);
  if (answer.status < 200 || answer.status >= 300) {
    const details = json && typeof json === 'object' ? json as Record<string, unknown> : undefined;
    const code = typeof details?.error === 'string' ? details.error : undefined;
    if (code === 'account_locked') gatewayConfig().onAccountLocked?.();
    throw new GatewayRequestError(kindForStatus(answer.status), `Gateway trả ${answer.status}`, answer.status, code, details);
  }
  if (!FeedbackCreateResponseSchema.safeParse(json).success) {
    throw new GatewayRequestError('contract', 'Phản hồi /v1/feedback lệch contract');
  }
}
