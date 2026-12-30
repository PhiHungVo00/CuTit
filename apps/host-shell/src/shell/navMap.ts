/** Bản đồ route → tab / màn tập trung (spec 5.2 + 8.8). Thuần chuỗi, không import React để test và nạp rẻ. */
export type TabId = 'hoc' | 'luyen-tap' | 'cu-tit' | 'ban-be' | 'ho-so';
export const TAB_IDS: readonly TabId[] = ['hoc', 'luyen-tap', 'cu-tit', 'ban-be', 'ho-so'];
export const TAB_HOME: Record<TabId, string> = { hoc: '/', 'luyen-tap': '/luyen-tap-chung', 'cu-tit': '/hoi-thoai', 'ban-be': '/ban-be', 'ho-so': '/ho-so' };

/** Đường cũ → đường mới (link, lịch sử, PWA đã cài không được gãy) */
export const LEGACY_REDIRECTS: Record<string, string> = {
  '/tuy-chinh': '/cai-dat',
  '/kham-pha': '/luyen-tap-chung',
  '/camera': '/hoi-thoai'
};

const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, '') : p);
export const hasTabStudyBar = (pathname: string): boolean => Object.values(TAB_HOME).includes(norm(pathname));
const first = (p: string) => '/' + (norm(p).split('/')[1] ?? '');

const TAB_BY_SEGMENT: Record<string, TabId> = {
  '/': 'hoc',
  '/bai-hoc': 'hoc',
  '/kiem-tra': 'hoc',
  '/xung-ho': 'luyen-tap',
  '/van-hoa': 'luyen-tap',
  '/phuong-ngu': 'luyen-tap',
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
  '/thi-dua': 'ban-be',
  // Hộp thư thuộc Bạn bè; giữ nguyên những URL đã lưu và deep link thông báo.
  '/tin-nhan': 'ban-be',
  '/goi': 'ban-be',
  '/moi': 'ban-be',
  '/ho-so': 'ho-so',
  '/tien-do': 'ho-so',
  '/huong-dan': 'ho-so',
  '/thong-bao': 'ho-so',
  '/tro-giup': 'ho-so',
  '/cai-dat': 'ho-so',
  '/bat-dau': 'ho-so',
  '/gop-y': 'ho-so',
  '/dang-nhap': 'ho-so',
  '/quyen-rieng-tu': 'ho-so',
  '/dieu-khoan': 'ho-so',
  '/tinh-trang': 'ho-so',
  '/tai-khoan-bi-khoa': 'ho-so'
};

export function tabOf(pathname: string): TabId | null {
  return TAB_BY_SEGMENT[first(pathname)] ?? null;
}

/** Màn tập trung: ẩn thanh tab và bong bóng (bài học, kiểm tra, nhập vai, gọi — đã có nút quay lại). Chat Cu Tít (/hoi-thoai) giữ thanh tab như prototype */
const FOCUS_SEGMENTS = new Set(['/goi-thoai', '/goi', '/bai-hoc', '/kiem-tra', '/nhap-vai']);
const CHAT_ROOM = /^\/tin-nhan\/(?!moi\/?$)[^/]+\/?$/;
/** Trên điện thoại, màn tập trung chiếm cả màn hình. Desktop giữ cột điều hướng bên trái. */
export const isFocusRoute = (pathname: string, wide = false): boolean =>
  !wide && (FOCUS_SEGMENTS.has(first(pathname)) || CHAT_ROOM.test(pathname) || /^\/ho-so\/nhan-vat\/?$/.test(pathname));


/** Các màn của Cu Tít (bong bóng mở) */
export const CUTIT_MODES = ['/hoi-thoai', '/nhap-vai', '/goi-thoai', '/camera'] as const;
export const isCuTitRoute = (pathname: string): boolean => (CUTIT_MODES as readonly string[]).includes(first(pathname));
