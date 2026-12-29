import { Alert, type AlertButton, type AlertOptions } from 'react-native';

export interface AppAlertOptions extends AlertOptions {
  /** Biểu tượng khóa trước tiêu đề, như `MediaConsent` của web. */
  lockIcon?: boolean;
  /** Phần "Chi tiết" mở ra được. */
  details?: { label: string; text: string };
  /** Liên kết tới một màn trong app, ví dụ chính sách quyền riêng tư. */
  link?: { label: string; route: string };
}

export interface AppAlertRequest {
  title: string;
  message?: string;
  buttons?: AlertButton[];
  options?: AppAlertOptions;
}

let present: ((request: AppAlertRequest) => void) | undefined;

export function setAlertPresenter(next: (request: AppAlertRequest) => void) {
  present = next;
  return () => { if (present === next) present = undefined; };
}

/** Gọi như `Alert.alert` nhưng hiện hộp thoại cùng kiểu với web; chưa có khung app thì dùng hộp của máy. */
export function appAlert(title: string, message?: string, buttons?: AlertButton[], options?: AppAlertOptions): void {
  if (present) present({ title, message, buttons, options });
  else if (options) Alert.alert(title, message, buttons, { cancelable: options.cancelable, onDismiss: options.onDismiss });
  else if (buttons) Alert.alert(title, message, buttons);
  else Alert.alert(title, message);
}
