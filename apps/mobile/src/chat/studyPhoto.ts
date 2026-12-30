import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { defineMessages } from '../i18n';
import { getDeviceSettings, updateDeviceSettings } from '../more/deviceSettings';
import { appAlert } from '../ui/appAlert';
import type { ChatImage } from './useConversation';

// Nguồn: apps/mfe-vision/src/i18n.ts
export const studyPhotoMessages = defineMessages(
  {
    title: 'Camera từ vựng',
    eyebrow: 'KHUNG QUAN SÁT',
    heroTitle: 'Chụp vật, học từ',
    frameHint: 'Khung nhận diện · chưa mở camera',
    cardsLink: 'Thẻ ôn',
    photoAlt: 'Ảnh vừa chụp',
    opening: 'Đang mở camera…',
    intro: 'Hướng camera vào một đồ vật quanh bạn để học tên tiếng Việt.',
    another: 'Chụp ảnh khác',
    openCamera: 'Mở camera',
    pick: 'Chọn ảnh có sẵn',
    analyzing: 'Đang nhận diện đồ vật…',
    openSettings: 'Mở cài đặt quyền',
    denied: 'Ứng dụng chưa được cấp quyền camera.',
    noCamera: 'Thiết bị này không mở được camera trong ứng dụng. Hãy dùng “Chọn ảnh có sẵn”.',
    notFound: 'Không tìm thấy camera. Hãy dùng “Chọn ảnh có sẵn”.',
    busy: 'Không mở được camera (có thể ứng dụng khác đang dùng).',
    badFile: 'Không đọc được ảnh này. Hãy chọn ảnh JPEG hoặc PNG khác.',
    videoLabel: 'Hình ảnh từ camera',
    capture: 'Chụp',
    cameraOff: 'Tắt camera',
    found: 'Đồ vật trong ảnh',
    none: 'Chưa nhận ra đồ vật nào',
    emptyHint: 'Hãy thử chụp một đồ vật đơn lẻ ở nơi đủ sáng, hoặc chọn ảnh khác.',
    mock: 'Nhãn mẫu: dịch vụ nhận diện ảnh chưa được nối, kết quả chưa phản ánh ảnh của bạn.',
    listenTo: 'Nghe “{word}”',
    listenSlowTo: 'Nghe chậm “{word}”',
    saved: '✓ Đã lưu',
    save: '+ Lưu ôn',
    privacy: 'Ảnh đi qua máy chủ Bé Cu Tít tới Google Gemini. Bé Cu Tít không lưu ảnh. Với gói miễn phí, Google có thể dùng ảnh để cải thiện sản phẩm và người của Google có thể xem lại. Tránh chụp mặt người hoặc giấy tờ cá nhân.',
    consentTitle: 'Ảnh của bạn đi đâu?',
    consentShort: 'Ảnh được thu nhỏ rồi gửi qua máy chủ Bé Cu Tít tới Google Gemini để nhận diện. Bé Cu Tít không lưu ảnh. Ứng dụng dùng gói miễn phí nên Google có thể dùng ảnh để cải thiện sản phẩm và người của Google có thể xem lại. Tránh chụp mặt người hoặc giấy tờ cá nhân.',
    consentDetails: 'Chi tiết',
    consentBody: 'Máy chủ của Google có thể đặt ở ngoài Việt Nam. Bạn có thể rút đồng ý trong Tùy chỉnh.',
    consentAgree: 'Đồng ý, tiếp tục',
    consentNo: 'Để sau',
    privacyPolicy: 'Đọc chính sách quyền riêng tư',
    error: 'Chưa nhận diện được ảnh. Hãy kiểm tra quyền camera hoặc kết nối mạng rồi thử lại.',
  },
  {
    title: 'Camera vocabulary',
    eyebrow: 'VIEWFINDER',
    heroTitle: 'Snap it, learn it',
    frameHint: 'Viewfinder · camera is off',
    cardsLink: 'Review cards',
    photoAlt: 'Photo just taken',
    opening: 'Opening the camera…',
    intro: 'Point the camera at an object around you to learn its Vietnamese name.',
    another: 'Take another photo',
    openCamera: 'Open camera',
    pick: 'Choose a photo',
    analyzing: 'Recognising objects…',
    openSettings: 'Open permission settings',
    denied: 'The app does not have camera permission.',
    noCamera: 'This device can’t open the camera in the app. Use “Choose a photo” instead.',
    notFound: 'No camera found. Use “Choose a photo” instead.',
    busy: 'Couldn’t open the camera (another app may be using it).',
    badFile: 'Couldn’t read this image. Please choose another JPEG or PNG.',
    videoLabel: 'Camera view',
    capture: 'Capture',
    cameraOff: 'Turn camera off',
    found: 'Objects in the photo',
    none: 'No objects recognised',
    emptyHint: 'Try photographing one object in good light, or choose another photo.',
    mock: 'Sample labels: image recognition is not connected, so these don’t reflect your photo.',
    listenTo: 'Listen to “{word}”',
    listenSlowTo: 'Listen slowly to “{word}”',
    saved: '✓ Saved',
    save: '+ Save',
    privacy: 'Photos go through the Bé Cu Tít server to Google Gemini. Bé Cu Tít does not keep them. On the free plan, Google may use photos to improve its products, and Google staff may review them. Avoid photographing faces or personal documents.',
    consentTitle: 'Where do your photos go?',
    consentShort: 'The photo is resized and sent through the Bé Cu Tít server to Google Gemini to recognise objects. Bé Cu Tít does not keep it. The app uses Google’s free plan, so Google may use the photo to improve its products, and Google staff may review it. Avoid photographing faces or personal documents.',
    consentDetails: 'Details',
    consentBody: 'Google’s servers may be outside Vietnam. You can withdraw consent in Settings.',
    consentAgree: 'Agree and continue',
    consentNo: 'Not now',
    privacyPolicy: 'Read the privacy policy',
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
      appAlert(t('consentTitle'), t('consentShort'), [
        { text: t('consentNo'), style: 'cancel', onPress: () => resolve(false) },
        { text: t('consentAgree'), onPress: () => resolve(true) },
      ], {
        cancelable: true,
        onDismiss: () => resolve(false),
        details: { label: t('consentDetails'), text: t('consentBody') },
        link: { label: t('privacyPolicy'), route: '/quyen-rieng-tu' },
      });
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
