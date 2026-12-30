import { defineMessages } from '@vietlearning/state';

/** Chuỗi giao diện của Shell (nằm ở bundle đầu: giữ ngắn). Từ điển của từng màn hình nằm trong MFE đó. */
export const { useT, t } = defineMessages(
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
  }
);

export type ShellKey = Parameters<ReturnType<typeof useT>>[0];
