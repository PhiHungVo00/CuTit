import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { request } from '@vietlearning/api-client';
import { SocialMeSchema } from '@vietlearning/contracts/api';
import { defineMessages } from '@vietlearning/state';

const { useT } = defineMessages(
  {
    chatSetup: 'Còn một bước nữa để bạn học nhắn tin được cho bạn.',
    chatSetupLink: 'Bật nhắn tin'
  },
  {
    chatSetup: 'One more step before your study buddies can message you.',
    chatSetupLink: 'Turn on messages'
  }
);

/**
 * Đã có bạn học nhưng CHÍNH MÌNH chưa tạo tài khoản hoặc chưa chọn tên bạn bè: bạn học bấm Nhắn tin sẽ bị từ chối mà mình
 * không hề biết. Nhắc một dòng, dẫn tới Tin nhắn (cổng ở đó tự hỏi đúng bước còn thiếu). Lỗi mạng thì im lặng.
 */
export default function ChatSetup() {
  const t = useT();
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    const stop = new AbortController();
    request('/v1/chat/settings', { schema: SocialMeSchema, signal: stop.signal }).then(
      (me) => !stop.signal.aborted && setMissing(me.chatAvailable !== false && (me.ineligible === 'guest' || me.ineligible === 'no_handle')),
      () => undefined
    );
    return () => stop.abort();
  }, []);
  if (!missing) return null;
  return (
    <section className="card stack">
      <p>{t('chatSetup')}</p>
      <Link to="/tin-nhan" className="quiet block">
        {t('chatSetupLink')}
      </Link>
    </section>
  );
}
