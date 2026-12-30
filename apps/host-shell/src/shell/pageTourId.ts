export const PAGE_TOUR_IDS = [
  'luyen-tap-chung', 'hoi-thoai', 'ban-be', 'ho-so', 'on-tap',
  'phat-am', 'ghep-cau', 'xung-ho', 'nhap-vai', 'bai-hoc'
] as const;

export type PageTourId = typeof PAGE_TOUR_IDS[number];

export function pageTourId(pathname: string): PageTourId | undefined {
  const path = pathname.replace(/\/$/, '').slice(1);
  return /^bai-hoc\/[^/]+$/.test(path) ? 'bai-hoc' : PAGE_TOUR_IDS.find((id) => id === path);
}
