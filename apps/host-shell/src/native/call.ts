import { onAudioRouteChanged, onHangup, requestCallPermissions, setSpeaker, startCallService, stopCallService } from '@vietlearning/native/call';
import type { CallNative } from '@vietlearning/mfe-social';
import { isNativeApp } from './platform';

/** Cầu nối native cấp cho màn gọi (Task 16). Bản web: undefined => màn gọi dùng mặc định "không làm gì", không có nút loa. */
export const callNative = (): CallNative | undefined =>
  isNativeApp ? { startCallService, stopCallService, requestCallPermissions, setSpeaker, onHangup, onAudioRouteChanged } : undefined;
