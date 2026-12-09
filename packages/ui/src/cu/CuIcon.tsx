/** Icon trang trí tham chiếu symbol `cu-<id>` (icon tab nằm sẵn trong index.html, phần còn lại trong <CuSprite />). */
export function CuIcon({ id, viewBox, className }: { id: string; viewBox?: string; className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox={viewBox} className={className}>
      <use href={`#cu-${id}`} />
    </svg>
  );
}

/** Nhân vật phụ trích từ prototype (webp, tải khi vẽ): Bà Năm, Mai, và hai tư thế Cu Tít dùng làm ảnh đại diện (chân dung) và gợi ý (nghe). Cu Tít dùng <CuTit /> có sẵn. */
export const CU_CAST = {
  elder: new URL('../../assets/cast/ba-nam.webp', import.meta.url).href,
  mai: new URL('../../assets/cast/mai.webp', import.meta.url).href,
  cutit: new URL('../../assets/cutit/cutit-chan-dung.webp', import.meta.url).href,
  cutitNghe: new URL('../../assets/cutit/cutit-nghe.webp', import.meta.url).href
} as const;
