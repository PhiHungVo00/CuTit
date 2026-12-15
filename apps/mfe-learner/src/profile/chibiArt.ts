import { encodeAvatarCanvas } from './compressAvatar';

/** Các lớp khóa cứng, không đưa URL hay nội dung người dùng vào vector. */
export const avatarLayers = ['hair', 'face', 'outfit', 'accessory', 'backdrop'] as const;
export type AvatarLayer = (typeof avatarLayers)[number];
type Variant = 0 | 1 | 2;
export const variants = [0, 1, 2] as const;
export type ChibiChoices = Record<AvatarLayer, Variant>;
export const initialChibi: ChibiChoices = { hair: 0, face: 0, outfit: 0, accessory: 0, backdrop: 0 };

const backgrounds = [
  ['#f9eed6', '#efd6ad', '#ffedb5', '#b6b98b'],
  ['#edf3de', '#c9e0b6', '#fff2c4', '#a3b889'],
  ['#f1eaf6', '#cfdbec', '#fbebd8', '#aaa3c2']
] as const;
const garments = [
  ['#ae7658', '#825140', '#633d33'], ['#86ae80', '#537d5d', '#32564a'], ['#e8a77c', '#bf775d', '#8e5045']
] as const;
const hair = [
  `<path d="M37 177c13-5 7-20 15-35-15 7-17 2-20-3 14-1 23-22 36-35-8-1-15-7-17-12 17 4 21-7 34-17 17-13 47-22 78-23 41-1 70 13 93 36 13 14 18 27 27 38 5 7 11 11 15 13-1 7-11 9-17 7 5 10 11 15 16 18-5 7-15 7-23 2 3 13-7 26-20 27l-14 14-6-20c-5-23-14-40-29-53 0 15 5 27 14 39-18 1-42-14-51-34 0 15 3 26 13 37-31 1-46-19-48-44-2 13 1 24 4 30-19-3-28-10-33-22-9 18-23 26-33 23 5-6 7-13 6-20-8 24-17 41-38 45 4-6 6-12 6-18-4 7-14 10-19 7z" fill="url(#hair)"/>
  <path d="M55 143q15-8 26-27m24 26q6-19 15-28m23-3q-11 25-4 42m28-41q3 30 22 44m21-49q12 21 21 32m18-39q19 22 25 48" fill="none" stroke="#1d1716" opacity=".72" stroke-width="1.4"/>
  <path d="M69 104q26-21 66-27 52-13 101 12 19 10 31 24-22-3-41-12-45-13-72-3-22 9-45 6-15-4-40 0z" fill="#ffddbe" stroke="none" opacity=".08"/>
  <g fill="#d3b8a4" stroke="none" opacity=".23"><ellipse cx="104" cy="104" rx="5" ry="10" transform="rotate(29 104 104)"/><ellipse cx="116" cy="102" rx="2.7" ry="5"/><ellipse cx="155" cy="99" rx="4" ry="9" transform="rotate(-15 155 99)"/><ellipse cx="166" cy="101" rx="2.2" ry="4.8"/><ellipse cx="221" cy="112" rx="3.7" ry="8" transform="rotate(-32 221 112)"/></g>`,
  `<path d="M54 189c-15-8-19-18-11-43 0-29 12-47 37-66 23-21 50-26 81-27 30-3 70 12 96 40 19 21 30 53 24 87-4 15-13 19-29 20l-10-17q-23-23-32-66c-18 38-59 49-101 44 10-8 18-16 22-28-11 15-31 33-54 34l-6 24z" fill="url(#hair)"/>
  <path d="M65 126q27-35 79-45m-64 66q27-7 68-54m-23 59q47-15 73-53m15-2q23 14 38 49m-5-23q19 21 19 50" fill="none" stroke="#a27663" stroke-width="2.1" opacity=".35"/>
  <g fill="#edd0b5" stroke="none" opacity=".24"><ellipse cx="95" cy="111" rx="6" ry="12" transform="rotate(45 95 111)"/><ellipse cx="108" cy="102" rx="3" ry="7" transform="rotate(35 108 102)"/><ellipse cx="231" cy="112" rx="5" ry="10" transform="rotate(-33 231 112)"/></g>`,
  `<path d="M51 193c-16-8-22-26-17-38 3-13 8-17 13-21-4-18 4-33 19-40-4-20 12-33 32-31 4-19 28-28 45-18 12-16 36-16 48 1 15-8 34 0 40 15 16-1 37 11 37 30 18 8 26 26 22 43 8 13 8 29-2 39 2 12-9 28-25 28l-20-14c-2-14-11-26-20-31-5 18-41 15-53-2-13 18-46 12-54-1-12 16-37 15-48 7l-3 28z" fill="url(#hair)"/>
  <path d="M59 139q-6-15 12-25 13-5 20 3m1-32q11-18 33-14 11 2 13 12m17-19q18-15 34-3 7 5 7 11m29 4q15 0 23 17m8 18q15 8 12 30" fill="none" stroke="#876356" stroke-width="3.2" opacity=".51"/>
  <g fill="#ecdac7" stroke="none" opacity=".22"><ellipse cx="107" cy="80" rx="5" ry="9" transform="rotate(40 107 80)"/><ellipse cx="162" cy="61" rx="4" ry="7" transform="rotate(56 162 61)"/><ellipse cx="225" cy="77" rx="4" ry="8" transform="rotate(-32 225 77)"/></g>`
] as const;

const eye = (shift: number) => `<g transform="translate(${shift} 0)">
  <path d="M91 199c-1-15 9-28 23-29 15-1 28 10 29 25 0 17-10 26-23 27-16 1-28-7-29-23z" fill="#fffdf6" stroke="#40251e" stroke-width="2.3"/>
  <path d="M91 195c6-25 35-31 48-13" fill="none" stroke="#371e1b" stroke-width="4.6" stroke-linecap="round"/>
  <ellipse cx="118" cy="198" rx="17.2" ry="21.1" fill="url(#iris)" stroke="none"/>
  <ellipse cx="118" cy="196" rx="10.2" ry="14" fill="#2d1b19" stroke="none"/>
  <path d="M106 207q10 11 25 0-5 13-13 13-8 0-12-13z" fill="#d3a98a" stroke="none" opacity=".4"/>
  <circle cx="112" cy="187" r="6.2" fill="#fffef8" stroke="none"/>
  <circle cx="125" cy="185" r="3.1" fill="#fffef8" stroke="none"/>
  </g>`;
const closedEye = (shift: number) => `<path transform="translate(${shift} 0)" d="M98 199q17-22 36-2" fill="none" stroke="#562d24" stroke-width="4.6"/><path transform="translate(${shift} 0)" d="M98 199l-5-4m7 1-3-6" fill="none" stroke="#562d24" stroke-width="2"/>`;
const openSmile = `<path d="M139 224q23-5 43-1c0 18-9 27-21 28-12 0-21-9-22-27z" fill="#853c31" stroke="#844535" stroke-width="2"/>
  <path d="M142 225q19-3 37-1-9 5-18 5-9 0-19-4z" fill="#fff8eb" stroke="none"/>
  <path d="M145 240c7-10 24-11 32-1-4 8-10 10-17 11-6 0-12-4-15-10z" fill="#eb917c" stroke="none"/>`;
const mouth = [openSmile, openSmile, '<path d="M145 232q15 11 30-3" fill="none" stroke="#8c4f3d" stroke-width="3.1"/><path d="M155 244q6 2 12-1" fill="none" stroke="#d99782" stroke-width="2"/>'] as const;

const hat = `<path d="M14 158q11-43 82-95c19-14 42-35 63-45 8-4 15 1 23 7 51 36 98 79 116 117 12 24 3 43-17 54-23 14-70 15-120 10-86 9-145-13-147-48z" fill="url(#hatInside)"/>`;
const brim = `<path d="M14 157c2-16 12-36 35-59 37-37 77-64 108-80 6-3 14-2 21 2 35 22 80 59 104 87 14 17 18 32 19 43-31-26-83-66-139-67-59 0-111 29-148 74z" fill="url(#hatTop)"/>
  <path d="M33 130q55-42 126-53 61 5 118 48M53 108q51-31 105-39 50 4 96 35M77 87q40-22 81-29 38 4 74 24M108 62q26-10 51-14 27 2 46 13m-44-43-35 63m35-63-60 70m62-69 21 61m-19-59 48 70m-60-67L77 100m96-78 62 80" fill="none" stroke="#aa795e" opacity=".49" stroke-width="1"/>
  <path d="M19 149q66-59 142-70 62 3 134 66" fill="none" stroke="#fae1b9" stroke-width="4"/>`;
const scarf = `<path d="M128 249q-9 20-12 55h23l9-53m24 0 10 53h23q-3-30-14-56" fill="url(#check)"/>`;
const glasses = `<g fill="none" stroke="#66453a" stroke-width="3.8"><rect x="86" y="172" width="60" height="49" rx="19"/><rect x="177" y="172" width="60" height="49" rx="19"/><path d="M146 190q16-8 31 0m-91-5-14-5m165 5 13-6"/></g><path d="M96 191l8-10m83 10 8-10" fill="none" stroke="#fff9e7" opacity=".82" stroke-width="3.1"/>`;

const bounds: Record<AvatarLayer, string> = {
  hair: '30 53 260 165', face: '62 145 198 109', outfit: '83 238 153 81', accessory: '0 0 320 320', backdrop: '0 0 320 320'
};

export function chibiSvg(p: ChibiChoices, detail?: AvatarLayer): string {
  const [sky, ground, sun, hills] = backgrounds[p.backdrop];
  const [light, shade, deep] = garments[p.outfit];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="${detail ? bounds[detail] : '0 0 320 320'}">
  <defs>
  <linearGradient id="bg" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="${ground}"/></linearGradient>
  <radialGradient id="skin" cx=".46" cy=".57" r=".71"><stop stop-color="#ffe5cb"/><stop offset=".65" stop-color="#ffd2ae"/><stop offset="1" stop-color="#e2a27e"/></radialGradient>
  <radialGradient id="blush"><stop stop-color="#ec8a7b" stop-opacity=".58"/><stop offset="1" stop-color="#ef9f90" stop-opacity="0"/></radialGradient>
  <linearGradient id="hair" x2="0" y2="1"><stop stop-color="#242021"/><stop offset=".57" stop-color="#393132"/><stop offset="1" stop-color="#2f2728"/></linearGradient>
  <linearGradient id="iris" x2="0" y2="1"><stop stop-color="#372827"/><stop offset=".5" stop-color="#50362d"/><stop offset="1" stop-color="#93694c"/></linearGradient>
  <linearGradient id="shirt" x2=".7" y2="1"><stop stop-color="${light}"/><stop offset=".6" stop-color="${shade}"/><stop offset="1" stop-color="${deep}"/></linearGradient>
  <linearGradient id="hatTop" x2=".43" y2="1"><stop stop-color="#ffe5b6"/><stop offset=".57" stop-color="#f5cfa3"/><stop offset="1" stop-color="#d69d73"/></linearGradient>
  <linearGradient id="hatInside" x2="0" y2="1"><stop stop-color="#bd805e"/><stop offset="1" stop-color="#9b6048"/></linearGradient>
  <pattern id="check" width="12" height="12" patternUnits="userSpaceOnUse"><path d="M0 0h12v12H0z" fill="#fff6e8"/><path d="M0 0h6v12H0z" fill="#6c6158" opacity=".74"/><path d="M0 0h12v6H0z" fill="#4d4743" opacity=".71"/><path d="M.7 0v12m0-.7h12" fill="none" stroke="#413831" stroke-width=".7" opacity=".42"/></pattern>
  <filter id="sticker" x="-.08" y="-.08" width="1.16" height="1.16"><feMorphology in="SourceAlpha" operator="dilate" radius="4" result="edge"/><feFlood flood-color="#fffbef"/><feComposite in2="edge" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <path d="M0 0h320v320H0z" fill="url(#bg)"/>
  <circle cx="272" cy="59" r="26" fill="${sun}"/>
  <path d="M0 261c34-24 56-33 89-23s57 0 95-14c42-16 66 22 136-15v111H0z" fill="${hills}" opacity=".41"/>
  <g fill="none" opacity=".8" stroke="#fffdf0" stroke-width="2.6" stroke-linecap="round"><path d="M36 53v12m-6-6h12m245 39v12m-6-6h12M23 220v8m-4-4h8m267 5v8m-4-4h8"/><path d="M25 276q9-8 22 0m234-2q9-8 20 0" opacity=".64"/></g>
  <ellipse cx="160" cy="305" rx="77" ry="9" fill="#7e5b52" opacity=".16"/>
  <g filter="url(#sticker)" stroke="#52362d" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
  ${p.accessory === 0 ? hat : ''}
  <path d="M89 306c6-25 15-44 37-55q16-9 34-9 18 0 34 9c22 11 31 30 37 55z" fill="url(#shirt)"/>
  <path d="M94 304q10-35 33-48m65 1q26 13 34 47m-66-31v32" fill="none" stroke="${deep}" stroke-width="1.7"/>
  <path d="M166 277h15v10q-9 4-15 0z" fill="${shade}" stroke="${light}" stroke-width="1.5"/>
  <path d="M147 239h27v13q-12 18-27 0z" fill="#eaae8a" stroke-width="2.1"/>
  <path d="M79 200c-12-3-22 5-21 17 0 9 10 20 23 14m158-31c12-3 22 5 21 17 0 9-10 20-23 14" fill="#f0b795"/>
  <path d="M65 218q5-8 13-2m177 2q-5-8-13-2" fill="none" stroke="#b77967" stroke-width="2"/>
  <path d="M71 173C72 113 116 83 160 83c47 0 90 29 90 91v27c0 33-33 58-90 58s-90-25-90-58z" fill="url(#skin)"/>
  <path d="M81 222q19 28 54 30m48 0q31-5 50-23" stroke="#fff0dc" stroke-width="2" fill="none" opacity=".64"/>
  <ellipse cx="99" cy="224" rx="22" ry="13" fill="url(#blush)" stroke="none"/><ellipse cx="222" cy="224" rx="22" ry="13" fill="url(#blush)" stroke="none"/>
  <path d="M89 223l1-3m5 4 2-3m5 4 2-3m111 2 2-3m5 4 2-3m5 3 2-3" fill="none" stroke="#c87c69" opacity=".4" stroke-width="1.3"/>
  ${hair[p.hair]}
  <path d="M103 165q13-9 24-1m66 0q11-8 23 1" stroke="#59342a" stroke-width="3.2" fill="none"/>
  ${p.face === 1 ? closedEye(0) : eye(0)}${p.face === 0 ? eye(85) : closedEye(85)}
  <ellipse cx="160" cy="214" rx="3.5" ry="2.6" fill="#fff3dc" stroke="none"/><path d="M158 217q2 1 4 0" stroke="#b27a67" stroke-width="1.2" fill="none"/>
  ${mouth[p.face]}
  ${p.accessory === 0 ? brim + scarf : p.accessory === 1 ? glasses : ''}
  </g>
  </svg>`;
}

export function avatarPreview(p: ChibiChoices, detail?: AvatarLayer): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(chibiSvg(p, detail));
}

export async function exportChibi(p: ChibiChoices): Promise<Blob> {
  const image = new Image();
  image.src = avatarPreview(p);
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('avatar_canvas');
  ctx.drawImage(image, 0, 0, 256, 256);
  return encodeAvatarCanvas(canvas, ['image/jpeg']);
}
