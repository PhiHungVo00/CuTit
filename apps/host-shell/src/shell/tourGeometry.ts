export type Box = { x: number; y: number; width: number; height: number };
type TipSize = { width: number; height: number };
const MARGIN = 10, GAP = 12;
const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, x));

/** Lỗ sáng luôn nằm trong phần màn hình đang thấy, kể cả khi phóng to. */
export function spotlightBox(target: Box, view: Box, pad = 5): Box | null {
  const x = Math.max(view.x, target.x), y = Math.max(view.y, target.y);
  const right = Math.min(view.x + view.width, target.x + target.width);
  const bottom = Math.min(view.y + view.height, target.y + target.height);
  if (right <= x || bottom <= y) return null;
  const leftPadded = Math.max(view.x, x - pad), topPadded = Math.max(view.y, y - pad);
  return {
    x: leftPadded,
    y: topPadded,
    width: Math.min(view.x + view.width, right + pad) - leftPadded,
    height: Math.min(view.y + view.height, bottom + pad) - topPadded
  };
}

/** Ưu tiên không đè lên mục được rọi; hộp có thể tự cuộn trên màn hình thấp. */
export function placeTourTip(view: Box, target: Box | null, tip: TipSize): Box {
  const minX = view.x + MARGIN, minY = view.y + MARGIN;
  const right = view.x + view.width - MARGIN, bottom = view.y + view.height - MARGIN;
  const width = Math.min(tip.width, right - minX);
  const fitHeight = Math.min(tip.height, bottom - minY);
  if (!target) return { x: minX + (right - minX - width) / 2, y: minY + (bottom - minY - fitHeight) / 2, width, height: fitHeight };
  const below = bottom - target.y - target.height - GAP, above = target.y - minY - GAP;
  const left = target.x - minX - GAP, rightSide = right - target.x - target.width - GAP;
  const centeredX = clamp(target.x + (target.width - width) / 2, minX, right - width);
  const centeredY = clamp(target.y + (target.height - fitHeight) / 2, minY, bottom - fitHeight);
  if (below >= fitHeight) return { x: centeredX, y: target.y + target.height + GAP, width, height: fitHeight };
  if (above >= fitHeight) return { x: centeredX, y: target.y - GAP - fitHeight, width, height: fitHeight };
  if (rightSide >= width) return { x: target.x + target.width + GAP, y: centeredY, width, height: fitHeight };
  if (left >= width) return { x: target.x - width - GAP, y: centeredY, width, height: fitHeight };
  // Khi cả hai chỗ trống thấp (điện thoại nằm ngang), vẫn cho cuộn nội dung và thoát.
  const room = Math.max(above, below);
  const height = Math.min(fitHeight, Math.max(Math.min(120, fitHeight), room));
  return { x: centeredX, y: clamp(below >= above ? target.y + target.height + GAP : target.y - GAP - height, minY, bottom - height), width, height };
}
