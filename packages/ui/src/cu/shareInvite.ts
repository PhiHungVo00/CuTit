/** Link mở thẳng màn nhập mã đã điền sẵn. Trong app Android origin là localhost nên dùng địa chỉ app web. */
export const inviteLink = (code: string) => `${location.host === 'localhost' ? 'https://app.becutit.me' : location.origin}/moi/${code}`;

/**
 * Gửi link mời: mở bảng chia sẻ của máy (một chạm tới Zalo, Messenger…); máy không có hoặc trình duyệt không cho thì chép link.
 * `blocked` = cả hai đều không được, phía gọi hiện mã để chép tay.
 */
export async function shareInvite(code: string, title: string, text: string): Promise<'shared' | 'copied' | 'blocked'> {
  const url = inviteLink(code);
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') return 'shared'; // người dùng tự đóng bảng chia sẻ
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'blocked';
  }
}
