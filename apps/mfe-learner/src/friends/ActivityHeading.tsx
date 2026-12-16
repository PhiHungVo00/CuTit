/** Cùng nét viền ấm của các vật phẩm trong Bạn bè. Không nhận dạng bằng màu. */
export function ActivityHeading({ group, title }: { group?: boolean; title: string }) {
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
      <svg aria-hidden="true" focusable="false" viewBox="0 0 48 48"
        style={{ width: 34, height: 34, flex: 'none', stroke: '#59453b', strokeWidth: 1.8 }} strokeLinecap="round" strokeLinejoin="round">
        {group ? <g transform="rotate(-6 24 24)">
          <rect x="5" y="9" width="38" height="33" rx="7" fill="#b7d5df" />
          <rect x="5" y="7" width="38" height="32" rx="6" fill="#fff9eb" />
          <path d="M5 17v-4q0-6 6-6h26q6 0 6 6v4z" fill="#95c5d6" />
          <path d="M15 4v7m18-7v7" strokeWidth="3.5" />
          <path d="m24 19 2.7 5.1 5.7 1-4.1 4 .9 5.7-5.2-2.7-5.1 2.7.9-5.7-4.2-4 5.8-1z" fill="#f8cf71" />
        </g> : <>
          <path d="M14 39 33 6m-17 0 18 33" strokeWidth="3.5" />
          <path d="m32 7 10 12-17 1z" fill="#a1cbb1" />
          <path d="M17 7 5 19l19 1z" fill="#facf70" />
          <circle cx="24" cy="30" r="7" fill="#fff6e4" />
          <path d="m21 30 2 2 4-5" fill="none" strokeWidth="2.3" />
        </>}
      </svg>
      <h2>{title}</h2>
    </div>
  );
}
