import { useState } from 'react';
import type { FriendInvite } from '@vietlearning/contracts/api';
import { defineMessages, useLearner } from '@vietlearning/state';

/** Chuỗi chỉ thẻ này dùng, nằm cùng chunk lười để tab Bạn bè không nặng thêm */
const { useT } = defineMessages(
  {
    inviteCode: 'Mã mời của bạn',
    inviteExpires: 'Hết hạn: {when}',
    share: 'Gửi link mời',
    shareText: 'Học tiếng Việt cùng mình trên Bé Cu Tít nhé!',
    linkCopied: '✓ Đã chép link, dán vào tin nhắn nhé',
    copy: 'Chép mã',
    copied: '✓ Đã chép'
  },
  {
    inviteCode: 'Your invite code',
    inviteExpires: 'Expires: {when}',
    share: 'Send invite link',
    shareText: 'Learn Vietnamese with me on Bé Cu Tít!',
    linkCopied: '✓ Link copied, paste it in a message',
    copy: 'Copy code',
    copied: '✓ Copied'
  }
);

/** Link mở thẳng màn nhập mã đã điền sẵn. Trong app Android origin là localhost nên dùng địa chỉ app web. */
const inviteLink = (code: string) => `${location.host === 'localhost' ? 'https://app.becutit.me' : location.origin}/moi/${code}`;

/** Mã mời vừa tạo: gửi link hoặc chép mã. FriendsPanel đặt `key` theo mã nên mã mới thì nhãn "Đã chép" về như cũ. */
export default function InviteCode({ invite, title }: { invite: FriendInvite; title: string }) {
  const t = useT();
  const lang = useLearner((s) => s.preferences.uiLanguage);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const copy = async (what: 'code' | 'link', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      /* trình duyệt chặn chép: mã vẫn hiện để chép tay */
    }
  };
  /** Có bảng chia sẻ của máy thì mở (một chạm tới Zalo, Messenger…); không có thì chép link */
  const share = async () => {
    const url = inviteLink(invite.code);
    if (!navigator.share) return copy('link', url);
    await navigator.share({ title, text: t('shareText'), url }).catch(() => undefined); // đóng bảng chia sẻ không phải lỗi
  };
  return (
    <div className="stack">
      <span className="lbl">{t('inviteCode')}</span>
      <span data-testid="friend-invite-code" className="invite-code">
        {invite.code}
      </span>
      <span className="note">
        {t('inviteExpires', { when: new Date(invite.expiresAt).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }) })}
      </span>
      <button type="button" className="cta block" onClick={() => void share()}>
        {copied === 'link' ? t('linkCopied') : t('share')}
      </button>
      <button type="button" className="quiet block" onClick={() => void copy('code', invite.code)}>
        {copied === 'code' ? t('copied') : t('copy')}
      </button>
    </div>
  );
}
