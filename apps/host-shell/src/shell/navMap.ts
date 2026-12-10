/** Bản đồ route → tab / màn tập trung (spec 5.2 + 8.8). Thuần chuỗi, không import React để test và nạp rẻ. */
export type TabId = 'hoc' | 'luyen-tap' | 'cu-tit' | 'ban-be' | 'ho-so';
export const TAB_IDS: readonly TabId[] = ['hoc', 'luyen-tap', 'cu-tit', 'ban-be', 'ho-so'];
export const TAB_HOME: Record<TabId, string> = { hoc: '/', 'luyen-tap': '/luyen-tap-chung', 'cu-tit': '/hoi-thoai', 'ban-be': '/ban-be', 'ho-so': '/ho-so' };

/** Đường cũ → đường mới (link, lịch sử, PWA đã cài không được gãy) */
export const LEGACY_REDIRECTS: Record<string, string> = {
  '/tuy-chinh': '/cai-dat',
  '/kham-pha': '/luyen-tap-chung'
};

const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, '') : p);
const first = (p: string) => '/' + (norm(p).split('/')[1] ?? '');

const TAB_BY_SEGMENT: Record<string, TabId> = {
  '/': 'hoc',
  '/bai-hoc': 'hoc',
  '/kiem-tra': 'hoc',
  '/xung-ho': 'hoc',
  '/van-hoa': 'hoc',
  '/phuong-ngu': 'hoc',
  '/on-tap': 'luyen-tap',
  '/phat-am': 'luyen-tap',
  '/phong-thanh': 'luyen-tap',
  '/luyen-tap': 'luyen-tap',
  '/luyen-tap-chung': 'luyen-tap',
  '/ghep-cau': 'luyen-tap',
  '/hoi-thoai': 'cu-tit',
  '/nhap-vai': 'cu-tit',
  '/goi-thoai': 'cu-tit',
  '/camera': 'cu-tit',
  '/ban-be': 'ban-be',
  // Dự án 4: tin nhắn mở từ Hồ sơ (không thêm tab mới); mã mời thuộc tab Bạn bè
  '/tin-nhan': 'ho-so',
  '/moi': 'ban-be',
  '/ho-so': 'ho-so',
  '/tien-do': 'ho-so',
  '/cai-dat': 'ho-so',
  '/bat-dau': 'ho-so',
  '/gop-y': 'ho-so',
  '/dang-nhap': 'ho-so',
  '/quyen-rieng-tu': 'ho-so'
};

export function tabOf(pathname: string): TabId | null {
  return TAB_BY_SEGMENT[first(pathname)] ?? null;
}

/** Màn tập trung: ẩn thanh tab và bong bóng (bài học, kiểm tra, nhập vai, gọi, camera — đã có nút quay lại). Chat Cu Tít (/hoi-thoai) giữ thanh tab như prototype */
const ALWAYS_FOCUS = new Set(['/goi-thoai', '/camera', '/goi']);
/** Chỉ toàn màn trên điện thoại (≤590px); từ 591px trở lên giữ khung trái (thanh tab thành cột) như prototype */
const NARROW_FOCUS = new Set(['/bai-hoc', '/kiem-tra', '/nhap-vai']);
/** Một cuộc trò chuyện (/tin-nhan/<id>, trừ /tin-nhan/moi): toàn màn trên điện thoại để ô soạn tin không bị thanh tab che */
const CHAT_ROOM = /^\/tin-nhan\/(?!moi\/?$)[^/]+\/?$/;
/** `wide` = màn từ 591px: chỉ gọi thoại, gọi bạn và camera còn toàn màn */
export const isFocusRoute = (pathname: string, wide = false): boolean =>
  ALWAYS_FOCUS.has(first(pathname)) || (!wide && (NARROW_FOCUS.has(first(pathname)) || CHAT_ROOM.test(pathname)));

/** Màn giữ khung trái trên màn rộng nhưng từng toàn màn trên điện thoại: nội dung giãn đầy khung (cao và ngang) */
export const isFillRoute = (pathname: string): boolean => NARROW_FOCUS.has(first(pathname)) || CHAT_ROOM.test(pathname);

/** Các màn của Cu Tít (bong bóng mở) */
export const CUTIT_MODES = ['/hoi-thoai', '/nhap-vai', '/goi-thoai', '/camera'] as const;
export const isCuTitRoute = (pathname: string): boolean => (CUTIT_MODES as readonly string[]).includes(first(pathname));
