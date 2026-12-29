import { NativeModules } from 'react-native';
import { FEEDBACK_LIMITS } from '@vietlearning/contracts/api';

export interface FeedbackPhoto {
  uri: string;
  name: string;
  type: string;
  size: number;
}

/** Cạnh dài tối đa sau khi vẽ lại, bằng `IMAGE_MAX_EDGE` của màn Góp ý trên web. */
const MAX_EDGE = 1920;

const mediaPicker = () => NativeModules.CuTitMediaPicker as
  | { pickImage(maxEdge: number): Promise<FeedbackPhoto | null>; cleanup(uri: string): void }
  | undefined;

export const canPickFeedbackPhoto = () => Boolean(mediaPicker()?.pickImage);

/** Bộ chọn của máy vẽ lại ảnh thành JPEG nên mất EXIF và vị trí. `null` = người dùng bấm hủy. */
export async function pickFeedbackPhoto(): Promise<FeedbackPhoto | null> {
  const picker = mediaPicker();
  const photo = picker ? await picker.pickImage(MAX_EDGE) : null;
  if (photo && photo.size > FEEDBACK_LIMITS.imageBytes) {
    picker?.cleanup(photo.uri);
    throw new Error('image_too_large');
  }
  return photo;
}

export const dropFeedbackPhoto = (photo: FeedbackPhoto) => mediaPicker()?.cleanup(photo.uri);
