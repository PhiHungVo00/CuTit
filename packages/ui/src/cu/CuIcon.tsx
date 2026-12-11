/** Icon trang trí tham chiếu symbol `cu-<id>` (icon tab nằm sẵn trong index.html, phần còn lại trong <CuSprite />). */
export function CuIcon({ id, viewBox, className }: { id: string; viewBox?: string; className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox={viewBox} className={className}>
      <use href={`#cu-${id}`} />
    </svg>
  );
}

export { CU_CAST } from './cast.js';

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
