/**
 * "Đang bận" theo route (khớp apps/host-shell/src/update/busy.ts):
 * màn bài học/bài tập/cuộc gọi — không hiện màn chặn, không cắt ngang giữa chừng.
 */
export const BUSY_ROUTES: readonly string[] = [
  '/bai-hoc',
  '/kiem-tra',
  '/on-tap',
  '/luyen-tap',
  '/ghep-cau',
  '/nhap-vai',
  '/phong-thanh',
  '/phat-am',
  '/goi-thoai',
  '/goi',
];

const firstSegment = (path: string): string => '/' + (path.split('?')[0].split('/')[1] ?? '');

export function isBusy(path: string): boolean {
  return BUSY_ROUTES.includes(firstSegment(path));
}
