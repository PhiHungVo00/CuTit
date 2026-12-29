import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { dismissProfileNotice, listProfileNotices } from '@vietlearning/api-client/profileNotices';
import type { ProfileNotice } from '@vietlearning/contracts/api/profileNotice';
import { defineMessages } from '@vietlearning/state';

const { useT } = defineMessages({
  region: 'Lời nhắn về hồ sơ',
  change_avatar: 'Bạn đổi ảnh đại diện khác nhé?',
  change_name: 'Bạn đổi tên hiển thị khác nhé?',
  removed_avatar: 'Ảnh đại diện của bạn đã được gỡ',
  removed_name: 'Tên hiển thị của bạn đã được đặt lại',
  offensive_avatar: 'Ảnh này có thể làm bạn học khác khó chịu.',
  offensive_name: 'Tên này có thể làm bạn học khác khó chịu.',
  impersonation_avatar: 'Ảnh này dễ khiến mọi người nhầm bạn với người khác.',
  impersonation_name: 'Tên này dễ khiến mọi người nhầm bạn với người khác.',
  personal_info_avatar: 'Ảnh này có thể lộ thông tin riêng của bạn.',
  personal_info_name: 'Tên này có thể lộ thông tin riêng của bạn.',
  advertising_avatar: 'Ảnh này trông giống quảng cáo.',
  advertising_name: 'Tên này trông giống quảng cáo.',
  other_avatar: 'Ảnh này chưa hợp với lớp học chung.',
  other_name: 'Tên này chưa hợp với lớp học chung.',
  later: 'Bạn chọn lại lúc nào tiện cũng được, bài học vẫn như cũ.',
  again: 'Bạn chọn lại bất cứ lúc nào, bài học vẫn như cũ.',
  goAvatar: 'Đổi ảnh',
  goName: 'Đổi tên',
  dismissChange: 'Để sau',
  dismissRemoved: 'Đã hiểu'
}, {
  region: 'Notes about your profile',
  change_avatar: 'Could you pick another picture?',
  change_name: 'Could you pick another display name?',
  removed_avatar: 'Your profile picture was removed',
  removed_name: 'Your display name was reset',
  offensive_avatar: 'This picture may upset other learners.',
  offensive_name: 'This name may upset other learners.',
  impersonation_avatar: 'People may mistake you for someone else with this picture.',
  impersonation_name: 'People may mistake you for someone else with this name.',
  personal_info_avatar: 'This picture may reveal your private details.',
  personal_info_name: 'This name may reveal your private details.',
  advertising_avatar: 'This picture looks like an ad.',
  advertising_name: 'This name looks like an ad.',
  other_avatar: 'This picture doesn’t quite fit a shared class.',
  other_name: 'This name doesn’t quite fit a shared class.',
  later: 'Change it whenever suits you. Your lessons stay the same.',
  again: 'Pick a new one any time. Your lessons stay the same.',
  goAvatar: 'Change picture',
  goName: 'Change name',
  dismissChange: 'Later',
  dismissRemoved: 'Got it'
});

/** Lời nhắc nhẹ về ảnh, tên. Không chặn gì: người học đổi, để sau hoặc bỏ qua đều được. Lỗi mạng thì không hiện. */
export default function ProfileNotices({ onChange }: { onChange: () => void }) {
  const t = useT();
  const [items, setItems] = useState<ProfileNotice[]>([]);
  useEffect(() => {
    const request = new AbortController();
    listProfileNotices(request.signal).then(setItems, () => undefined);
    return () => request.abort();
  }, []);
  const dismiss = (id: string) => {
    setItems((prev) => prev.filter((n) => n.id !== id));
    dismissProfileNotice(id).then(onChange, () => undefined);
  };
  if (!items.length) return null;
  return (
    <section aria-label={t('region')}>
      {items.map((n) => (
        <div key={n.id} className="card stack profile-notice">
          <h2>{t(`${n.kind}_${n.target}`)}</h2>
          <p className="note">{t(`${n.reason}_${n.target}`)} {t(n.kind === 'change' ? 'later' : 'again')}</p>
          <div className="invite-actions">
            <Link className="cta" to={n.target === 'avatar' ? '/ho-so/nhan-vat' : '/ho-so/ten-hien-thi'}>{t(n.target === 'avatar' ? 'goAvatar' : 'goName')}</Link>
            <button type="button" className="quiet" onClick={() => dismiss(n.id)}>{t(n.kind === 'change' ? 'dismissChange' : 'dismissRemoved')}</button>
          </div>
        </div>
      ))}
    </section>
  );
}
