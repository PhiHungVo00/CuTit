/**
 * Từ điển vi/en cho các thành phần khung app (WelcomeSheet, Tour, BubbleIntro, TabStudyBar).
 * Chép nguyên văn từ web (`defineMessages`) — không tự dịch khi web đã có.
 */
import { defineMessages } from './index';

// Nguồn: apps/host-shell/src/i18n.ts
export const shellFullMessages = defineMessages(
  {
    appTitle: 'Học Tiếng Việt Cùng Bé Cu Tít',
    homeEyebrow: 'HÀNH TRÌNH CỦA BẠN',
    homeTitle: 'Chào bạn!',
    homeGuide: 'Hướng dẫn sử dụng',
    homeLevel: 'TRÌNH ĐỘ {level}',
    learn: 'Học',
    tabPractice: 'Luyện tập',
    tabCuTit: 'Cu Tít',
    tabFriends: 'Bạn bè',
    tabProfile: 'Hồ sơ',
    pathLoading: 'Đang tải lộ trình…',
    open: 'Mở',
    loading: 'Đang mở màn hình…',
    connectionSlow: 'Mạng chậm · Đang mở…',
    offline: 'Đang ngoại tuyến · Nội dung đã tải vẫn dùng được',
    mainNav: 'Điều hướng chính',
    railSub: 'HỌC TIẾNG VIỆT',
    chunkFailed: 'Không tải được màn hình. Kiểm tra kết nối mạng rồi thử lại.',
    screenError: 'Màn hình này gặp lỗi.',
    retry: 'Thử lại',
    reportBug: 'Báo lỗi',
  },
  {
    appTitle: 'Learn Vietnamese with Cu Tít',
    homeEyebrow: 'YOUR JOURNEY',
    homeTitle: 'Hi there!',
    homeGuide: 'User guide',
    homeLevel: 'LEVEL {level}',
    learn: 'Learn',
    tabPractice: 'Practice',
    tabCuTit: 'Cu Tít',
    tabFriends: 'Friends',
    tabProfile: 'Profile',
    pathLoading: 'Loading your path…',
    open: 'Open',
    loading: 'Opening…',
    connectionSlow: 'Slow connection · Opening…',
    offline: 'Offline · Downloaded content still works',
    mainNav: 'Main navigation',
    railSub: 'LEARN VIETNAMESE',
    chunkFailed: 'Could not load this screen. Check your connection and try again.',
    screenError: 'Something went wrong on this screen.',
    retry: 'Try again',
    reportBug: 'Report a bug',
  },
);

// Nguồn: apps/host-shell/src/shell/BubbleIntro.tsx
export const bubbleIntroMessages = defineMessages(
  {
    intro: 'Cu Tít ở đây! Chạm vào mình để hỏi bất cứ lúc nào.',
    reminder: 'Mỗi ngày một chặng ngắn. Chọn chặng nổi bật trên bản đồ nhé!',
    ask: 'Hỏi Bé Cu Tít',
    ok: 'Đã hiểu'
  },
  {
    intro: 'Cu Tít is here! Tap me to ask anything, any time.',
    reminder: 'One short stop a day. Pick the highlighted stop on the map!',
    ask: 'Ask Bé Cu Tít',
    ok: 'Got it'
  },
);

// Nguồn: apps/host-shell/src/shell/WelcomeSheet.tsx
export const welcomeSheetMessages = defineMessages(
  {
    title: 'Chào bạn mới!',
    body: 'Bắt đầu bằng một bài tiếng Việt ngắn.',
    steps: 'Ba việc bạn có thể làm',
    learn: 'Học theo lộ trình',
    practice: 'Luyện phát âm và ôn bài',
    progress: 'Xem tiến độ trong Hồ sơ',
    guide: 'Xem hướng dẫn',
    saved: 'Muốn giữ tiến độ trên nhiều máy?',
    signIn: 'Đăng nhập',
    register: 'Tạo tài khoản',
    guest: 'Học thử, chưa cần tài khoản'
  },
  {
    title: 'Welcome!',
    body: 'Start with a short Vietnamese lesson.',
    steps: 'Three things to try',
    learn: 'Follow your learning path',
    practice: 'Practice speaking and review',
    progress: 'Track progress in Profile',
    guide: 'Explore the app',
    saved: 'Want to keep your progress across devices?',
    signIn: 'Sign in',
    register: 'Create account',
    guest: 'Try it first, no account yet'
  },
);

// Nguồn: apps/host-shell/src/shell/LearnerSpotlight.tsx
export const spotlightMessages = defineMessages(
  {
    count: 'Bước {step} / {total}',
    skip: 'Bỏ qua',
    back: 'Quay lại',
    next: 'Tiếp',
    finish: 'Xong',
    book: 'Xem sổ tay',
    start: 'Mở bài này',
    learn: 'Học',
    learnInfo: 'Nút Học đưa bạn về lộ trình. Bản đồ cho biết bài nào đã xong và bài nào đang mở.',
    practice: 'Luyện tập',
    practiceInfo: 'Mở mục này để ôn thẻ đến hạn, luyện thanh điệu hoặc ghép câu mà không cần bắt đầu một bài mới.',
    helper: 'Cu Tít',
    helperInfo: 'Chạm Cu Tít để hỏi về tiếng Việt hoặc tìm chế độ nhập vai. Không có quyền nào được bật trong hướng dẫn.',
    friends: 'Bạn bè',
    friendsInfo: 'Tại đây bạn tìm bạn và xem mục tiêu học cùng nhau. Các chức năng khác tùy bản ứng dụng và tài khoản.',
    profile: 'Hồ sơ',
    profileInfo: 'Xem tiến độ hoặc mở Cài đặt để đổi ngôn ngữ, âm thanh, quyền riêng tư. Mở Trợ giúp & góp ý để xem lại hướng dẫn.',
    lesson: 'Học tiếp',
    lessonInfo: 'Đây là chỗ bắt đầu hoặc tiếp tục bài đang mở. Bạn có thể học ngay mà chưa cần tạo tài khoản.',
    lessonFallback: 'Chọn bài đang mở trên lộ trình để bắt đầu hoặc học tiếp.'
  },
  {
    count: 'Step {step} of {total}',
    skip: 'Skip',
    back: 'Back',
    next: 'Next',
    finish: 'Done',
    book: 'Open the guidebook',
    start: 'Open this lesson',
    learn: 'Learn',
    learnInfo: 'Learn takes you to your path. The map shows which lessons are complete and which one is open.',
    practice: 'Practice',
    practiceInfo: 'Open Practice to review due cards, work on tones or build sentences without starting a new lesson.',
    helper: 'Cu Tít',
    helperInfo: 'Tap Cu Tít to ask about Vietnamese or find roleplay. This tour does not turn on any permissions.',
    friends: 'Friends',
    friendsInfo: 'Find friends and see shared learning goals. Other features depend on your app version and account.',
    profile: 'Profile',
    profileInfo: 'See progress or open Settings for language, sound, privacy. Open Help & feedback to replay this guide.',
    lesson: 'Continue learning',
    lessonInfo: 'Use this button to start or resume the available lesson. You can learn without creating an account first.',
    lessonFallback: 'Choose the available lesson on the path to start or resume learning.'
  },
);

// Nguồn: apps/host-shell/src/shell/TabStudyBar.tsx
export const tabStudyBarMessages = defineMessages(
  { progress: 'Xem tiến độ', one: 'ngày', many: 'ngày', notifications: 'Thông báo', unreadCount: '{n} chưa đọc' },
  { progress: 'See progress', one: 'day', many: 'days', notifications: 'Notifications', unreadCount: '{n} unread' },
);
