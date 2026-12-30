/** Cùng nét viền ấm của các vật phẩm trong Bạn bè. Không nhận dạng bằng màu. */
export function ActivityHeading({ title }: { title: string }) {
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
      <svg aria-hidden="true" focusable="false" viewBox="0 0 48 48"
        style={{ width: 34, height: 34, flex: 'none', stroke: '#59453b', strokeWidth: 1.8 }} strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 39 33 6m-17 0 18 33" strokeWidth="3.5" />
        <path d="m32 7 10 12-17 1z" fill="#a1cbb1" />
        <path d="M17 7 5 19l19 1z" fill="#facf70" />
        <circle cx="24" cy="30" r="7" fill="#fff6e4" />
        <path d="m21 30 2 2 4-5" fill="none" strokeWidth="2.3" />
      </svg>
      <h2>{title}</h2>
    </div>
  );
}
