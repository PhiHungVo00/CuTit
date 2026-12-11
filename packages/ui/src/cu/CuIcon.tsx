/** Icon trang trí tham chiếu symbol `cu-<id>` (icon tab nằm sẵn trong index.html, phần còn lại trong <CuSprite />). */
export function CuIcon({ id, viewBox, className }: { id: string; viewBox?: string; className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox={viewBox} className={className}>
      <use href={`#cu-${id}`} />
    </svg>
  );
}

/** Nhân vật phụ trích từ prototype (webp, tải khi vẽ): Bà Năm, Mai. Cu Tít dùng <CuTit /> có sẵn. */
export const CU_CAST = {
  elder: new URL('../../assets/cast/ba-nam.webp', import.meta.url).href,
  mai: new URL('../../assets/cast/mai.webp', import.meta.url).href,
  /** Cu Tít toàn thân (cùng bộ chibi với Bà Năm, Mai): chào, nghĩ, động viên/khen, ăn mừng */
  wave: new URL('../../assets/cast/cutit-wave.webp', import.meta.url).href,
  think: new URL('../../assets/cast/cutit-think.webp', import.meta.url).href,
  coach: new URL('../../assets/cast/cutit-coach.webp', import.meta.url).href,
  happy: new URL('../../assets/cast/cutit-happy.webp', import.meta.url).href
} as const;

/** Vật phẩm minh họa nhiều màu của prototype (symbol `<id>-prop` trong <CuSprite />): village, market, card-book, dial-control... */
export function CuProp({ id, className = '' }: { id: string; className?: string }) {
  return (
    <span className={`prop ${className}`.trim()} aria-hidden="true">
      <svg viewBox="0 0 100 82">
        <use href={`#cu-${id}-prop`} />
      </svg>
    </span>
  );
}
