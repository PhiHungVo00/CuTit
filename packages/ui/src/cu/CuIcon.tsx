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
  mai: new URL('../../assets/cast/mai.webp', import.meta.url).href
} as const;

/** Tư thế Cu Tít dùng làm nhân vật trong khung (webp của prototype, tải khi vẽ). */
export const CU_POSE = {
  think: new URL('../../assets/cast/cutit-think.webp', import.meta.url).href,
  praise: new URL('../../assets/cutit/cutit-khen.webp', import.meta.url).href,
  talk: new URL('../../assets/cutit/cutit-noi.webp', import.meta.url).href
} as const;
