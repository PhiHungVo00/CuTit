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
  wave: new URL('../../assets/cutit/cutit-chao.webp', import.meta.url).href,
  think: new URL('../../assets/cutit/cutit-suy-nghi.webp', import.meta.url).href,
  coach: new URL('../../assets/cutit/cutit-dong-vien.webp', import.meta.url).href,
  happy: new URL('../../assets/cutit/cutit-an-mung.webp', import.meta.url).href
} as const;

/** Tư thế Cu Tít dùng làm nhân vật trong khung (webp của prototype, tải khi vẽ). */
export const CU_POSE = {
  think: new URL('../../assets/cutit/cutit-suy-nghi.webp', import.meta.url).href,
  praise: new URL('../../assets/cutit/cutit-khen.webp', import.meta.url).href,
  talk: new URL('../../assets/cutit/cutit-noi.webp', import.meta.url).href
} as const;

/** Vật phẩm minh họa nhiều màu (symbol `cu-<id>-prop`: card-book, tone-staff, market, village, letter-note…). */
export function CuProp({ id, className = '' }: { id: string; className?: string }) {
  return (
    <span className={`prop ${className}`.trim()} aria-hidden="true">
      <svg viewBox="0 0 100 82">
        <use href={`#cu-${id}-prop`} />
      </svg>
    </span>
  );
}
