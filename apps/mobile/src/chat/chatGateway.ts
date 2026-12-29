import {
  GatewayRequestError,
  kindForStatus,
  request,
} from '@vietlearning/api-client';
import { gatewayConfig } from '@vietlearning/api-client/config';
import {
  APP_BUILD_HEADER,
  APP_CHANNEL_HEADER,
} from '@vietlearning/contracts/api/appVersion';
import {
  AgentUIBlockType,
  ChatEventSchema,
  ChatSummarizeResponseSchema,
  VoiceTurnRequestSchema,
  type ChatEvent,
  type ChatHistoryItem,
  type ChatSummarizeRequest,
  type UiAction,
  type VoiceTurnRequest,
} from '@vietlearning/contracts/api/chat';
import { TranscribeResponseSchema } from '@vietlearning/contracts/api/endpoints';
import { session, type AuthUser } from '../auth/session';
import { cameraCurrent, cameraDenied, cameraOwnerMatches, cameraToken, confirmCamera, rejectCamera, type CameraAccess } from './cameraConsent';
import { confirmVoice, voiceCurrent, voiceDenied, voiceToken, rejectVoice, type VoiceAccess } from './voiceConsent';
import { getUiLanguage } from '../i18n';
import { openTurnContext } from './turnContext';
import { handleUpdateRequiredBody } from '../update/bridge';

export type Done = Extract<ChatEvent, { type: 'done' }>;
type Owner = Pick<AuthUser, 'userId' | 'kind'>;
const TURN_PATH = '/v1/chat/turn';
const STALL_MS = 15_000;

export async function chatOwner(): Promise<Owner> {
  const owner =
    (await session.info()) ??
    ((await session.getToken()) && (await session.info()));
  if (!owner)
    throw new GatewayRequestError('unauthorized', 'Phiên chưa sẵn sàng');
  return owner;
}

export async function sendTurn(
  owner: Owner,
  input: {
    sessionId: string;
    userText: string;
    history: ChatHistoryItem[];
    summary?: string;
    imageBase64?: string;
    uiAction?: UiAction;
    /** 'call' = gọi theo lượt: gia sư trả lời văn nói ngắn. */
    mode?: 'chat' | 'call';
  },
  onEvent: (event: ChatEvent) => void,
  signal: AbortSignal,
  proof?: CameraAccess,
): Promise<Done> {
  const scope = openTurnContext(owner, signal);
  try {
    const context = await scope.read();
    const parsed = VoiceTurnRequestSchema.safeParse({
      ...input,
      ...context,
      explanationLanguage: getUiLanguage(),
      // Cuộc gọi chỉ đọc lời, không hiện thẻ tương tác.
      ...(input.mode === 'call' ? {} : { supportedBlocks: AgentUIBlockType.options }),
    });
    if (!parsed.success)
      throw new GatewayRequestError('invalid-request', 'Tin nhắn không hợp lệ');

    const image = !!input.imageBase64;
    const imageToken = async (rejected?: string) => {
      await scope.assertCurrent();
      if (!proof || !cameraOwnerMatches(owner, proof.owner) || !(await confirmCamera(proof, scope.signal))) throw cameraDenied();
      const value = await cameraToken(proof, scope.signal, rejected);
      await scope.assertCurrent();
      return value;
    };
    const run = async (token: string) => {
      await scope.assertCurrent();
      if (image && !cameraCurrent(proof, scope.signal)) throw cameraDenied();
      const result = await streamNative(parsed.data, token, onEvent, scope.signal);
      await scope.assertCurrent();
      return result;
    };
    const token = image ? await imageToken() : await scope.token();
    try {
      return await run(token);
    } catch (error) {
      if (image && error instanceof GatewayRequestError && error.code === 'camera_consent_required') rejectCamera(proof);
      if (
        scope.signal.aborted ||
        !(error instanceof GatewayRequestError) ||
        error.status !== 401
      )
        throw error;
      // Retry only the exact frozen context for this same owner generation.
      const refreshed = image ? await imageToken(token) : await scope.token(token);
      return await run(refreshed);
    }
  } finally {
    scope.close();
  }
}

// Fetch của React Native không cấp ReadableStream cho streamEvents của api-client.
// XHR cấp responseText tăng dần khi đăng ký onprogress, dùng cùng cấu hình và lỗi Gateway.
function streamNative(
  body: VoiceTurnRequest,
  token: string,
  onEvent: (event: ChatEvent) => void,
  signal: AbortSignal,
): Promise<Done> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Đã dừng'));
      return;
    }
    const xhr = new XMLHttpRequest();
    const { baseUrl, appBuild, appChannel, timeoutMs, onAccountLocked } = gatewayConfig();
    let offset = 0;
    let buffer = '';
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const close = () => {
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      xhr.abort();
    };
    const fail = (error: unknown) => {
      if (settled) return;
      close();
      reject(error);
    };
    const abort = () => fail(new Error('Đã dừng'));
    const watch = (delay: number) => {
      clearTimeout(timer);
      timer = setTimeout(
        () => fail(new GatewayRequestError('timeout', 'Hết thời gian chờ')),
        delay,
      );
    };
    const read = () => {
      if (settled || xhr.status < 200 || xhr.status >= 300) return;
      try {
        buffer += xhr.responseText.slice(offset);
        offset = xhr.responseText.length;
        let boundary: RegExpExecArray | null;
        while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
          const frame = buffer.slice(0, boundary.index);
          buffer = buffer.slice(boundary.index + boundary[0].length);
          const data = frame
            .split(/\r?\n/)
            .filter(line => line.startsWith('data:'))
            .map(line => line.slice(5).trimStart())
            .join('\n');
          if (!data) continue;
          let event: ChatEvent;
          try {
            event = ChatEventSchema.parse(JSON.parse(data));
          } catch {
            throw new GatewayRequestError(
              'contract',
              'Sự kiện SSE lệch contract',
            );
          }
          if (event.type === 'error') {
            throw new GatewayRequestError(
              'server',
              event.message ?? 'Gia sư gặp lỗi khi trả lời.',
              undefined,
              event.code,
            );
          }
          if (event.type === 'done') {
            close();
            resolve(event);
            return;
          }
          watch(STALL_MS);
          onEvent(event);
        }
      } catch (error) {
        fail(error);
      }
    };
    xhr.onprogress = read;
    xhr.onerror = () =>
      fail(new GatewayRequestError('offline', 'Mất kết nối giữa chừng'));
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        let details: Record<string, unknown> | undefined;
        try {
          const json: unknown = JSON.parse(xhr.responseText);
          if (json && typeof json === 'object' && !Array.isArray(json))
            details = json as Record<string, unknown>;
        } catch {
          // Gateway có thể trả lỗi HTTP với thân rỗng.
        }
        const code =
          typeof details?.error === 'string' ? details.error : undefined;
        if (xhr.status === 426) handleUpdateRequiredBody(details);
        if (code === 'account_locked') onAccountLocked?.();
        fail(
          new GatewayRequestError(
            kindForStatus(xhr.status),
            'Gateway trả lỗi',
            xhr.status,
            code,
            details,
          ),
        );
        return;
      }
      read();
      if (!settled)
        fail(
          new GatewayRequestError('offline', 'Câu trả lời bị ngắt giữa chừng'),
        );
    };
    try {
      xhr.open('POST', baseUrl + TURN_PATH);
      xhr.setRequestHeader('Accept', 'text/event-stream');
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      if (appBuild !== undefined)
        xhr.setRequestHeader(APP_BUILD_HEADER, String(appBuild));
      if (appChannel) xhr.setRequestHeader(APP_CHANNEL_HEADER, appChannel);
      signal.addEventListener('abort', abort, { once: true });
      watch(Math.min(timeoutMs, STALL_MS));
      xhr.send(JSON.stringify(body));
    } catch (error) {
      fail(error);
    }
  });
}

export function summarize(
  owner: Owner,
  body: ChatSummarizeRequest,
  signal: AbortSignal,
) {
  return request('/v1/chat/summarize', {
    body,
    signal,
    schema: ChatSummarizeResponseSchema,
    getToken: rejected => session.getUserToken(owner, rejected),
  });
}

export async function transcribe(path: string, signal: AbortSignal, access: VoiceAccess) {
  if (!(await confirmVoice(access, signal))) throw voiceDenied();
  const body = new FormData();
  body.append('audio', {
    uri: path.startsWith('file:') ? path : `file://${path}`,
    name: 'cu-tit.wav',
    type: 'audio/wav',
  });
  // The multipart version is not authorization. Before a token refresh/retry
  // get a fresh same-owner server ACK; never send old audio as the next user.
  body.append('voiceConsent', '4');
  try {
    const value = await request('/v1/speech/transcribe', {
      body, signal, schema: TranscribeResponseSchema,
      getToken: async rejected => {
        if (rejected && !(await confirmVoice(access, signal))) throw voiceDenied();
        return voiceToken(access, signal, rejected);
      },
    });
    if (!(await confirmVoice(access, signal)) || !voiceCurrent(access, signal)) throw voiceDenied();
    return value;
  } catch (error) {
    if (error instanceof GatewayRequestError && error.code === 'voice_consent_required') rejectVoice(access);
    throw error;
  }
}
