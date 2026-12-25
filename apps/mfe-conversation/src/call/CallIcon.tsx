/* Icon của thanh gọi Cu Tít, tự vẽ cùng kiểu với bộ @vietlearning/ui. Để riêng ở đây vì bộ chung nằm trong gói tải đầu. */
const PATHS = {
  video: ['M5.5 6.5h7.5a2.5 2.5 0 012.5 2.5v6a2.5 2.5 0 01-2.5 2.5H5.5A2.5 2.5 0 013 15V9a2.5 2.5 0 012.5-2.5z', 'M15.5 10.8L21 7.8v8.4l-5.5-3'],
  micro: ['M12 3.5a2.8 2.8 0 012.8 2.8v5a2.8 2.8 0 01-5.6 0v-5A2.8 2.8 0 0112 3.5z', 'M5.5 11.2a6.5 6.5 0 0013 0', 'M12 17.7v2.8'],
  tatMicro: ['M9.2 9.2v2.1a2.8 2.8 0 004.6 2.1', 'M14.8 11.3v-5a2.8 2.8 0 00-5.4-1', 'M5.5 11.2a6.5 6.5 0 0010.8 4.9', 'M18.5 11.2a6.5 6.5 0 01-.5 2.5', 'M12 17.7v2.8', 'M4.5 4l15 16'],
  phuDe: ['M6 5.5h12A2.5 2.5 0 0120.5 8v8a2.5 2.5 0 01-2.5 2.5H6A2.5 2.5 0 013.5 16V8A2.5 2.5 0 016 5.5z', 'M7 11h3.5', 'M13.5 11H17', 'M7 14.5h1.5', 'M11.5 14.5H17'],
  them: ['M5.5 12h.01', 'M12 12h.01', 'M18.5 12h.01'],
  gui: ['M4.5 11.5L19.5 4.5l-5 15-3-6z'],
  dong: ['M6.5 6.5l11 11', 'M17.5 6.5l-11 11'],
  xoayCamera: ['M4.5 10a8 8 0 0113.8-3.5l1.7 1.8', 'M20 4v4.3h-4.3', 'M19.5 14a8 8 0 01-13.8 3.5L4 15.7', 'M4 20v-4.3h4.3'],
  quayLai: ['M14.5 5.5L8 12l6.5 6.5'],
} as const;

export function CallIcon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth={name === 'them' ? 3 : 1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {PATHS[name].map((d) => <path key={d} d={d} />)}
    </svg>
  );
}
