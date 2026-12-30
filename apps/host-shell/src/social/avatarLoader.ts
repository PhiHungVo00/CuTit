import { setAvatarLoader } from '@vietlearning/mfe-social';
import { avatars } from './avatars';

/** Cắm bộ tải ảnh đại diện cho mfe-social (gọi lúc mở màn có avatar: Tin nhắn, Gọi, cuộc gọi đến). Nạp lười, gọi nhiều lần vô hại. */
export function installAvatarLoader(): void {
  setAvatarLoader((id) => avatars().then((m) => m.avatarUrl(id)));
}
