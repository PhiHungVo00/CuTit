/** Icon trang trí tham chiếu symbol `cu-<id>` (icon tab nằm sẵn trong index.html, phần còn lại trong <CuSprite />). */
export function CuIcon({ id, viewBox, className }: { id: string; viewBox?: string; className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox={viewBox} className={className}>
      <use href={`#cu-${id}`} />
    </svg>
  );
}
