/** Hình và icon của Bàn điều hành (nét tròn, tô nhẹ) theo prototype CuTit-Sang-Toi-Dong-Bo. Không tải thêm tệp ảnh: SVG nội tuyến. */
import type { ReactNode } from 'react';

const STROKE = '#67565e';
const Svg = ({ children, box = '0 0 24 24' }: { children: ReactNode; box?: string }) => (
  <svg viewBox={box} aria-hidden="true" focusable="false" fill="none" stroke={STROKE} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

export type OpsIcon = 'book' | 'chat' | 'stamp' | 'flame' | 'check' | 'bird';

export function OpsGlyph({ name }: { name: OpsIcon }) {
  switch (name) {
    case 'book':
      return (
        <Svg>
          <path d="M12 7c-2-2-5-2-8-2l-.8 13c3-.7 6-.4 8.8 1.5 2.8-1.9 5.8-2.2 8.8-1.5L20 5c-3 0-6 0-8 2Z" fill="#bfdecd" />
          <path d="M12 7v11m-5-7 2 .2m6 0 2-.2m-10 3.5 2 .2" />
          <circle cx="19" cy="5" r="2" fill="#ffdb72" stroke="none" />
        </Svg>
      );
    case 'chat':
      return (
        <Svg>
          <path d="M5 16c-1.7-1.2-2-3.1-2-5.1C3 6.7 6.7 4 12 4s9 2.7 9 6.9c0 4.2-3.5 7.1-9 7.1H8l-4 2z" fill="#f6dfaa" />
          <circle cx="8.3" cy="11.2" r="1" fill="#705050" stroke="none" />
          <circle cx="15.7" cy="11.2" r="1" fill="#705050" stroke="none" />
          <path d="M10.4 13q1.6 2 3.2 0" />
        </Svg>
      );
    case 'stamp':
      return (
        <Svg>
          <rect x="3.5" y="7.5" width="17" height="13" rx="3" fill="#f5dea8" />
          <path d="M12 8c-7 0-7-6-3.6-5.3C10.2 3 12 7.9 12 8Zm0 0c7 0 7-6 3.6-5.3C13.8 3 12 7.9 12 8Z" fill="#e3b9c7" />
          <path d="M12 8v12M5 12h14" />
        </Svg>
      );
    case 'flame':
      return (
        <Svg>
          <path d="M12 3c2 4 6 4 6 9 0 3-2 6-6 6s-6-2-6-5c0-3 2-5 4-7l.5 4c1.2-2 2-3.5 1.5-7Z" fill="#efb19c" />
          <path d="M11 19c-3-2-1-5 1-6 2 2 3 5 0 6" fill="#ffe189" stroke="none" />
          <path d="M5 21h14" />
        </Svg>
      );
    case 'check':
      return (
        <Svg>
          <path d="m12 3 2.4 2.3 3.6-.1.8 3.4 2.3 2.8-1.9 3 .1 3.6-3.6.7-2.5 2.4-2.9-1.9-3.4.2-1.1-3.3L3 13l1.8-3.1.1-3.6 3.5-.8z" fill="#c7e0c6" />
          <path d="m8.7 12.2 2.1 2.2 4.6-5" />
        </Svg>
      );
    case 'bird':
      return (
        <Svg>
          <path d="M3 13q4-2 7-8 2-3 4 0 3 6 7 8 2 3-2 4H5q-4-1-2-4z" fill="#f4d9a2" />
          <path d="M4 14q8 3 16 0m-8-8-5 7m5-7 5 7" stroke="#a38266" />
          <path d="M8 17q1 4 4 4 3 0 4-4" fill="#badbcc" />
        </Svg>
      );
  }
}

/** Sổ hồ sơ ở khung đầu trang (trang trí). */
export function CardBookProp() {
  return (
    <svg viewBox="0 0 100 82" aria-hidden="true" focusable="false" fill="none" stroke="#68545f">
      <path d="M20 14h58q6 0 6 6v45q0 6-6 6H20q-5 0-5-6V20q0-6 5-6z" fill="#dfd4eb" strokeWidth="2.5" />
      <path d="M25 16v53M36 56h33M36 60h23" stroke="#9a87a9" strokeWidth="2" />
      <path d="M42 31H69v16H42z" fill="#fff6db" strokeWidth="2" />
      <path d="M15 25h8m-8 10h8m-8 10h8m-8 10h8" strokeWidth="2.5" />
    </svg>
  );
}
