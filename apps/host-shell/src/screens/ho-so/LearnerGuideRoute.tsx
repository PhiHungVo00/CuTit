import { Link, useLocation } from 'react-router-dom';
import { defineMessages } from '@vietlearning/state';
import { CuFrame, CuIcon } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
import { useChatEnabled } from '../../social/chatAvailability';
import './learner-guide.css';

const { useT } = defineMessages(
  {
    eyebrow: 'Sổ tay người học',
    title: 'Hướng dẫn sử dụng',
    lead: 'Mới bắt đầu? Mở lộ trình và chọn bài đang mở. Các mục dưới đây giúp bạn tìm đúng chỗ khi cần.',
    start: 'Mở lộ trình',
    tour: 'Thử hướng dẫn trên màn hình',
    backSettings: 'Về Cài đặt',
    learn: 'Học',
    learnText: 'Làm từng bài theo lộ trình. Mục Làm quen giúp bạn chọn mục tiêu, phương ngữ và trình độ nếu muốn.',
    placement: 'Làm quen và chọn trình độ',
    lookup: 'Tra xưng hô',
    culture: 'Xem văn hóa',
    practice: 'Luyện tập',
    practiceText: 'Ôn thẻ đến hạn, luyện sáu thanh hoặc ghép câu. Bạn có thể nghe và làm phần không cần mic trước.',
    drills: 'Mở Luyện tập',
    review: 'Ôn tập',
    tones: 'Luyện phát âm',
    helper: 'Cu Tít',
    helperText: 'Hỏi về tiếng Việt, thử nhập vai hoặc dùng camera học từ. Một số chế độ cần mạng hoặc quyền thiết bị. Bạn chỉ cấp quyền nếu muốn dùng.',
    ask: 'Mở Cu Tít',
    friends: 'Bạn bè',
    friendsText: 'Kết nối với bạn và xem mục tiêu học cùng nhau.',
    messaging: 'Nếu đã bật tính năng, vào Bạn bè › Tin nhắn để mở cuộc trò chuyện. Tính năng còn tùy phiên bản và quyền tài khoản.',
    friendsOpen: 'Mở Bạn bè',
    profile: 'Hồ sơ và Cài đặt',
    profileText: 'Xem tiến độ, đổi tên hiển thị hoặc ảnh đại diện; quản lý ngôn ngữ, âm thanh và quyền riêng tư. Muốn lưu tiến độ trên nhiều máy, mở Tài khoản để đăng nhập.',
    progress: 'Xem tiến độ',
    settings: 'Mở Cài đặt',
    feedback: 'Góp ý hoặc báo lỗi',
    repeat: 'Xem lại tại Hồ sơ › Cài đặt › Hướng dẫn sử dụng.'
  },
  {
    eyebrow: 'Learner guide',
    title: 'How to use Cu Tít',
    lead: 'New here? Open your path and choose an available lesson. Use this guide whenever you need to find something.',
    start: 'Open the learning path',
    tour: 'Start the on-screen tour',
    backSettings: 'Back to Settings',
    learn: 'Learn',
    learnText: 'Follow the path one lesson at a time. Getting started helps you choose a goal, dialect and level if you want.',
    placement: 'Get started and choose a level',
    lookup: 'Look up forms of address',
    culture: 'Explore culture',
    practice: 'Practice',
    practiceText: 'Review due cards, practice the six tones or build sentences. You can listen or choose exercises that do not need a mic.',
    drills: 'Open Practice',
    review: 'Review',
    tones: 'Practice pronunciation',
    helper: 'Cu Tít',
    helperText: 'Ask about Vietnamese, try roleplay or learn words with your camera. Some modes need internet or device access. Grant access only if you want to use them.',
    ask: 'Open Cu Tít',
    friends: 'Friends',
    friendsText: 'Connect with friends and see shared learning goals.',
    messaging: 'When available, open Friends › Messages to get to your conversations. Availability depends on the app version and your account.',
    friendsOpen: 'Open Friends',
    profile: 'Profile and settings',
    profileText: 'Track progress, change your display name or picture, and adjust language, sound and privacy settings. To keep progress across devices, go to Account and sign in.',
    progress: 'See progress',
    settings: 'Open Settings',
    feedback: 'Send feedback or report a bug',
    repeat: 'Find this guide again in Profile › Settings › How to use Cu Tít.'
  }
);
type T = ReturnType<typeof useT>;
type Key = Parameters<T>[0];
const TOPICS = [
  { id: 'learn', icon: 'book', text: 'learnText', links: [['/bat-dau', 'placement'], ['/xung-ho', 'lookup'], ['/van-hoa', 'culture']] },
  { id: 'practice', icon: 'repeat', text: 'practiceText', links: [['/luyen-tap-chung', 'drills'], ['/on-tap', 'review'], ['/phat-am', 'tones']] },
  { id: 'helper', icon: 'chat', text: 'helperText', links: [['/hoi-thoai', 'ask']] },
  { id: 'friends', icon: 'people', text: 'friendsText', links: [['/ban-be', 'friendsOpen']] },
  { id: 'profile', icon: 'user', text: 'profileText', links: [['/tien-do', 'progress'], ['/cai-dat', 'settings'], ['/gop-y', 'feedback']] }
] as const satisfies ReadonlyArray<{ id: Key; icon: string; text: Key; links: ReadonlyArray<readonly [string, Key]> }>;

/** Trang giới thiệu tĩnh: không đọc hồ sơ/token, không hỏi quyền hay khởi động phiên. */
export default function LearnerGuideRoute() {
  const chatEnabled = useChatEnabled();
  const t = useT();
  const { state } = useLocation();
  const firstVisit = state?.fromWelcome === true;
  const back = firstVisit ? undefined : <Link className="quiet detail-back inline-flex items-center" to="/cai-dat">
    <span aria-hidden="true">← </span>{t('backSettings')}
  </Link>;
  return (
    <div className="learner-guide">
      <CuFrame zone="passport" eyebrow={t('eyebrow')} title={t('title')} back={back}>
        <div className="mb-4 grid justify-items-start gap-2">
          <p className="text-ink-soft">{t('lead')}</p>
          <div className="flex flex-wrap gap-2">
            <Link className="cta" to="/" replace={firstVisit}>{t('start')} <CuIcon id="back" viewBox="0 0 24 24" className="size-[1em]! rotate-180" /></Link>
            <Link className="quiet inline-flex items-center" to="/" state={{ learnerTour: true }}>{t('tour')}</Link>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {TOPICS.map(({ id, icon, text, links }) => (
            <section className="card grid min-w-0 gap-2" key={id} aria-labelledby={`guide-${id}`}>
              <h2 id={`guide-${id}`} className="flex items-center gap-2"><CuIcon id={icon} className="h-6 w-6 shrink-0" />{t(id)}</h2>
              <p>{t(text)}</p>
              {id === 'friends' && chatEnabled && <p data-guide-messages>{t('messaging')}</p>}
              <ul className="m-0 list-none p-0">{links.map(([path, key]) => <li key={path}><Link className="inline-flex min-h-11 items-center font-bold underline" to={path}>{t(key)}</Link></li>)}</ul>
            </section>
          ))}
        </div>
        <p className="mt-3 text-sm text-ink-soft">{t('repeat')}</p>
      </CuFrame>
    </div>
  );
}
