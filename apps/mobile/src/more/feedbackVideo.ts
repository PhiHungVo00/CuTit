import { NativeModules } from 'react-native';

export interface FeedbackVideo {
  uri: string;
  name: string;
  type: string;
  size: number;
  durationMs: number;
}

/** Khóa chữ trong bảng `learnerFullMessages`, cùng tên với màn Góp ý trên web. */
export type FeedbackVideoError = 'fbErrVideoBig' | 'fbErrVideoLong' | 'fbErrVideoRead';

const picker = NativeModules.CuTitMediaPicker as
  | { pickVideoFile?(): Promise<FeedbackVideo | null>; cleanup(uri: string): void }
  | undefined;

/** Máy kiểm dung lượng (50 MB) và độ dài (60 giây) ngay lúc chọn, nên không có video quá cỡ nào về tới đây. */
export const canPickFeedbackVideo = typeof picker?.pickVideoFile === 'function';

/** `null` = người dùng bấm hủy. */
export const pickFeedbackVideo = async (): Promise<FeedbackVideo | null> => (await picker?.pickVideoFile?.()) ?? null;

export const dropFeedbackVideo = (video: FeedbackVideo) => picker?.cleanup(video.uri);

export function feedbackVideoError(err: unknown): FeedbackVideoError {
  const code = (err as { code?: unknown } | null)?.code;
  return code === 'E_VIDEO_BIG' ? 'fbErrVideoBig' : code === 'E_VIDEO_LONG' ? 'fbErrVideoLong' : 'fbErrVideoRead';
}

/** 24500 ms => "0:24", như `clock` trên web. */
export function feedbackClock(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
