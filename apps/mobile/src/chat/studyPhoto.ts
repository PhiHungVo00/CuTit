import { Alert, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { defineMessages } from '../i18n';
import { getDeviceSettings, updateDeviceSettings } from '../more/deviceSettings';
import type { ChatImage } from './useConversation';

export const studyPhotoMessages = defineMessages(
  {
    title: 'Camera từ vựng', camera: 'Chụp ảnh', gallery: 'Chọn ảnh', consent: 'Cho phép xử lý ảnh?',
    privacy: 'Ảnh được gửi qua máy chủ Bé Cu Tít để nhận diện đồ vật. Tránh chụp người hoặc thông tin riêng tư. Bạn có thể rút lại đồng ý ở Cài đặt.',
    agree: 'Đồng ý', cancel: 'Hủy', busy: 'Đang nhận diện…', listen: 'Nghe', save: 'Lưu thẻ ôn',
    saved: 'Đã lưu', empty: 'Chưa tìm thấy từ trong ảnh này.', mock: 'Kết quả minh họa',
    error: 'Chưa nhận diện được ảnh. Hãy kiểm tra quyền camera hoặc kết nối mạng rồi thử lại.',
  },
  {
    title: 'Camera vocabulary', camera: 'Take photo', gallery: 'Choose photo', consent: 'Allow photo processing?',
    privacy: 'The Bé Cu Tít server processes your photo to identify objects. Avoid photographing people or private information. You can withdraw consent in Settings.',
    agree: 'Allow', cancel: 'Cancel', busy: 'Identifying objects…', listen: 'Listen', save: 'Save flashcard',
    saved: 'Saved', empty: 'No vocabulary found in this photo.', mock: 'Sample results',
    error: 'Could not analyze the photo. Check camera permissions or your internet connection and try again.',
  },
);

type StudyPicker = { pickStudyPhoto(camera: boolean): Promise<{ base64: string } | null> };
const native = (NativeModules.CuTitStudyPhoto ?? NativeModules.CuTitMediaPicker) as StudyPicker | undefined;
export const canPickStudyPhoto = Boolean(native?.pickStudyPhoto);

export async function pickStudyPhoto(camera: boolean, signal?: AbortSignal): Promise<ChatImage | null> {
  if (!native?.pickStudyPhoto || signal?.aborted) return null;
  if (!getDeviceSettings().cameraConsent) {
    const { t } = studyPhotoMessages;
    const agreed = await new Promise<boolean>(resolve => {
      Alert.alert(t('consent'), t('privacy'), [
        { text: t('cancel'), style: 'cancel', onPress: () => resolve(false) },
        { text: t('agree'), onPress: () => resolve(true) },
      ], { cancelable: true, onDismiss: () => resolve(false) });
    });
    if (!agreed || signal?.aborted) return null;
    await updateDeviceSettings({ cameraConsent: true });
  }
  if (camera && Platform.OS === 'android') {
    const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
    if (permission !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('camera-permission');
  }
  if (signal?.aborted) return null;
  const photo = await native.pickStudyPhoto(camera);
  if (!photo || signal?.aborted || !getDeviceSettings().cameraConsent) return null;
  return { base64: photo.base64, uri: `data:image/jpeg;base64,${photo.base64}` };
}
