import { NativeModules, PermissionsAndroid, Platform, requireNativeComponent, type ViewProps } from 'react-native';

export interface LiveMediaNative {
  startMic(): Promise<boolean>;
  stopMic(): void;
  preparePlayer(): void;
  enqueuePcm(base64Data: string): void;
  stopPlayback(): void;
  disposePlayer(): void;
  startCamera(front: boolean): Promise<boolean>;
  stopCamera(): void;
  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

export const liveMedia = NativeModules.CuTitLiveMedia as LiveMediaNative | undefined;
export const NativeCameraPreview = liveMedia
  ? requireNativeComponent<ViewProps>('CuTitLiveCameraView')
  : null;

export const requestCallPermission = async (kind: 'mic' | 'camera') =>
  Platform.OS !== 'android' ||
  (await PermissionsAndroid.request(
    kind === 'mic' ? PermissionsAndroid.PERMISSIONS.RECORD_AUDIO : PermissionsAndroid.PERMISSIONS.CAMERA,
  )) === PermissionsAndroid.RESULTS.GRANTED;
