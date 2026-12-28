import { request, type RequestTokenProvider } from '@vietlearning/api-client';
import {
  AttachmentUploadResponseSchema,
  CHAT_LIMITS,
} from '@vietlearning/contracts/api/chat-social';
import { NativeModules, PermissionsAndroid, Platform } from 'react-native';

export interface PickedImage {
  uri: string;
  name: string;
  type: string;
  width: number;
  height: number;
  size: number;
}

export interface PickedVoice {
  uri: string;
  name: string;
  type: string;
  durationMs: number;
  size: number;
  waveform?: number[];
}

interface NativeMediaPicker {
  pickImage(maxEdge: number): Promise<PickedImage | null>;
  pickVoiceFile(): Promise<PickedVoice | null>;
  startVoiceRecording(): Promise<boolean>;
  stopVoiceRecording(cancel: boolean): Promise<PickedVoice | null>;
  cleanup(uri: string): void;
}

const native = NativeModules.CuTitMediaPicker as NativeMediaPicker | undefined;

export function pickChatImage(): Promise<PickedImage | null> {
  if (!native) return Promise.reject(new Error('media-picker-unavailable'));
  return native.pickImage(CHAT_LIMITS.imageMaxEdge);
}

export function pickChatVoiceFile(): Promise<PickedVoice | null> {
  if (!native) return Promise.reject(new Error('media-picker-unavailable'));
  return native.pickVoiceFile();
}

export async function startChatVoiceRecording(signal: AbortSignal): Promise<boolean> {
  if (!native) throw new Error('media-picker-unavailable');
  if (Platform.OS === 'android') {
    const granted = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    );
    if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
      throw new Error('mic-permission-denied');
    }
  }
  if (signal.aborted) return false;
  const started = await native.startVoiceRecording();
  if (!started || !signal.aborted) return started;
  await native.stopVoiceRecording(true);
  return false;
}

export function stopChatVoiceRecording(cancel = false): Promise<PickedVoice | null> {
  if (!native) return Promise.reject(new Error('media-picker-unavailable'));
  return native.stopVoiceRecording(cancel);
}

export function cleanupPickedMedia(uri: string): void {
  native?.cleanup(uri);
}

/**
 * Tải tệp đính kèm lên `POST /v1/chat/attachments` đúng khuôn Gateway:
 * phần `meta` (JSON) đi TRƯỚC phần `file` (`{ uri, name, type }`).
 */
export async function uploadChatAttachment(
  cid: string,
  file: PickedImage | PickedVoice,
  media: 'image' | 'voice',
  signal: AbortSignal,
  getToken: RequestTokenProvider,
): Promise<string> {
  const form = new FormData();
  const meta =
    media === 'image'
      ? {
          cid,
          width: (file as PickedImage).width,
          height: (file as PickedImage).height,
        }
      : {
          cid,
          ...((file as PickedVoice).durationMs > 0
            ? { durationMs: Math.round((file as PickedVoice).durationMs) }
            : {}),
          ...((file as PickedVoice).waveform?.length
            ? { waveform: (file as PickedVoice).waveform!.slice(0, CHAT_LIMITS.waveformMax) }
            : {}),
        };
  form.append('meta', JSON.stringify(meta));
  form.append('file', {
    uri: file.uri,
    name: file.name,
    type: file.type,
  });
  const res = await request('/v1/chat/attachments', {
    method: 'POST',
    body: form,
    schema: AttachmentUploadResponseSchema,
    signal,
    getToken,
  });
  return res.attachmentId;
}
