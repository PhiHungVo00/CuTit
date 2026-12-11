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
