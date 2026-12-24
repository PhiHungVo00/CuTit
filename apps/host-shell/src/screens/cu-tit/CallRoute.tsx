import { CallScreen } from '@vietlearning/mfe-conversation';
import { getPlatform, isNativeApp } from '../../native/platform';

function subscribeBackground(onBackground: () => void) {
  let subscribed = true;
  const handle = import('@capacitor/app').then(({ App }) => {
    if (!subscribed) return;
    const background = () => { if (subscribed) onBackground(); };
    // Trên iOS, hộp quyền hệ điều hành có thể làm app mất active mà chưa vào nền.
    return getPlatform() === 'ios'
      ? App.addListener('pause', background)
      : App.addListener('appStateChange', ({ isActive }) => { if (!isActive) background(); });
  }).catch(() => undefined);
  return () => {
    subscribed = false;
    void handle.then((registration) => registration?.remove()).catch(() => undefined);
  };
}

/** Route bọc mỏng để chunk lazy có tên ổn định "CallRoute". Màn gọi tự có đầu màn; `?video=0|1` do màn gọi đọc. */
export default function CallRoute() {
  return <CallScreen subscribeBackground={isNativeApp ? subscribeBackground : undefined} />;
}
