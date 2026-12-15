import { encodeAvatarCanvas } from './compressAvatar';

/** Chỉ tổ hợp các lớp do dự án vẽ; không có ảnh, văn bản hay URL người dùng trong SVG. */
export const avatarLayers = ['hair', 'face', 'outfit', 'accessory', 'backdrop'] as const;
export type AvatarLayer = (typeof avatarLayers)[number];
type Variant = 0 | 1 | 2;
export const variants = [0, 1, 2] as const;
export type ChibiChoices = Record<AvatarLayer, Variant>;
export const initialChibi: ChibiChoices = { hair: 0, face: 0, outfit: 0, accessory: 0, backdrop: 0 };

const background = [
  ['#f9e8bd', '#f3d79d', '#e6b75a', '#d1ad76'],
  ['#dcf0d1', '#d2e7b6', '#8ab17d', '#91b58b'],
  ['#e5e9ff', '#cfddf6', '#92acd4', '#a6b9d7']
] as const;
const clothes = [
  ['#976447', '#764733', '#d3ab74'],
  ['#487a5e', '#315841', '#deb875'],
  ['#a34e41', '#793a35', '#f4bb82']
] as const;

const hairs = [
  '<path d="M47 125C39 91 55 64 86 51c27-14 64-11 90 2 29 14 43 40 33 76l-16 7-3-28-15-15-6 15-17-18-6 17-20-15-2 18-19-12-13 17-18-9-15 29z" fill="#392b29"/><path d="M66 97q23-34 56-38m36 6q22 6 37 23" stroke="#6e4940" stroke-width="4"/>',
  '<path d="M47 131C30 97 52 62 79 50c27-12 52-12 79-3 15 5 24 12 32 24 24 13 28 33 18 63l-17-2-1-24q-14-10-23-36c-25 30-54 34-77 38l-16-8-12 31z" fill="#3d2e29"/><path d="M61 94c22-19 49-28 83-29m32 12q13 12 18 29" stroke="#765043" stroke-width="4"/>',
  '<path d="M46 130q-7-14-4-31 0-10 9-13-3-18 14-25-3-15 14-19 14-4 24 2 3-17 24-17 17 1 24 14 12-12 29-3 12 5 14 19 18 2 20 19 12 10 6 26 2 18-10 29l-18-1-4-24q-15 8-22-7-16 11-31-3-11 14-30 7-8 12-25 8l-7 20z" fill="#3c2928"/><path d="M68 82c-1-12 16-16 23-8m21-14c3-13 19-17 28-6m30 9q14-4 19 11" stroke="#704741" stroke-width="4"/>'
] as const;

const eyes = (cx: number) => '<ellipse cx="' + cx + '" cy="130" rx="13.8" ry="17.5" fill="#4c302c"/><ellipse cx="' + cx + '" cy="133" rx="9" ry="12" fill="#754737" stroke="none"/><ellipse cx="' + (cx-4) + '" cy="125" rx="5.4" ry="6.1" fill="#fff8ed" stroke="none"/><circle cx="' + (cx+5) + '" cy="136" r="2.9" fill="#fff8ed" stroke="none"/>';
const faces = [
  eyes(91) + eyes(165) + '<path d="M111 157q17 7 34 0c-1 13-6 18-17 18s-16-6-17-18z" fill="#6d3630"/><path d="M120 171q8-7 16 0" stroke="#f88f83" stroke-width="5"/>',
  '<path d="M77 133q14-20 28 0m46 0q14-20 28 0" fill="none" stroke-width="5"/><path d="M107 156q21 5 42 0-5 22-21 22t-21-22z" fill="#70372f"/><path d="M118 173q10-9 20 0" stroke="#fb927f" stroke-width="5"/>',
  eyes(91) + '<path d="M149 132q15-14 28-3m-18 1 10 8" fill="none" stroke-width="4.5"/><path d="M115 160q14 8 27-4" fill="none" stroke-width="4"/>'
] as const;

const accessories = [
  '<path d="M48 85 105 35q19-17 25-17 10 1 26 18l53 45q9 7-4 12C163 106 86 106 49 92q-8-3-1-7z" fill="#e6be79"/><path d="M62 85c35-8 94-8 137 0M85 65q45-12 89 1m-69-18q26-8 49 1m-23-26-13 58m13-58 15 58m-15-53L91 81m40-53 37 54" fill="none" stroke="#b88857" stroke-width="2"/><path d="M55 90c42 8 96 10 148-2" fill="none" stroke="#f7dd9b" stroke-width="5"/><path d="M80 197q45 11 97-1l-20 29-28-16-25 15z" fill="#f7f3dc"/><path d="m91 199 10 9 10-6 11 8 10-7 11 8 10-8 12 5m-64 6 9 6m41-3 8-5" fill="none" stroke="#675243" stroke-width="3"/>',
  '<g fill="none" stroke="#624639" stroke-width="4"><rect x="71" y="113" width="44" height="33" rx="14"/><rect x="141" y="113" width="44" height="33" rx="14"/><path d="M115 126q13-7 26 0m-70-6-13-5m127 5 13-5"/></g>',
  ''
] as const;

export function chibiSvg(pick: ChibiChoices): string {
  const [sky, horizon, sun, hills] = background[pick.backdrop];
  const [shirt, shadow, stitch] = clothes[pick.outfit];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="${horizon}"/></linearGradient><linearGradient id="cheeks" x2="0" y2="1"><stop stop-color="#ffe0b5"/><stop offset="1" stop-color="#f6ba92"/></linearGradient></defs>
  <path d="M0 0h256v256H0z" fill="url(#sky)"/>
  <circle cx="212" cy="49" r="25" fill="${sun}" opacity=".64"/>
  <path d="M-8 183q35-31 65-10t57-2q41-31 76-4t74-6v103H-8z" fill="${hills}" opacity=".55"/>
  <g fill="none" stroke="#fffbee" stroke-width="3" stroke-linecap="round" opacity=".84"><path d="M26 66v13m-6-7h12m192 31v12m-6-6h12m-191 60 2-3m191-11 3-4"/><path d="M22 223q14-21 27-7m-7 7q13-16 23-6m147 7q12-19 24-15" opacity=".7"/></g>
  <ellipse cx="128" cy="245" rx="85" ry="9" fill="#735544" opacity=".14"/>
  <g stroke="#553b34" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">
  <path d="M49 248q6-43 37-55l11-5h62l11 5q31 12 37 55z" fill="${shirt}"/>
  <path d="M55 244q9-35 30-45m84 0q20 9 30 45M129 215v33" fill="none" stroke="${shadow}" stroke-width="3.5"/>
  <path d="M150 222h22v12q-11 8-22 0z" fill="${shadow}" stroke="${stitch}" stroke-width="1.8"/>
  <path d="M114 181h29v13q-13 16-29 0z" fill="#f3b788"/>
  <path d="M59 120c-21-8-31 12-23 26 6 10 13 10 24 8m136-34c21-8 31 12 23 26-6 10-13 10-24 8" fill="#f3bb92"/>
  <path d="M51 133q-3-8-8-4m162 4q3-8 8-4" fill="none" stroke="#c98266" stroke-width="2.6"/>
  <path d="M56 129c-3-37 28-67 72-67s77 30 73 67l-3 18c-4 31-32 49-70 49s-65-18-69-49z" fill="url(#cheeks)"/>
  ${hairs[pick.hair]}
  <path d="M79 110q12-6 24 0m51 0q13-6 25 0" fill="none" stroke="#633f36" stroke-width="3.5"/>
  <ellipse cx="76" cy="150" rx="13" ry="7" fill="#eb8a82" stroke="none" opacity=".65"/><ellipse cx="180" cy="150" rx="13" ry="7" fill="#eb8a82" stroke="none" opacity=".65"/>
  <path d="M124 143q4-5 8 0" stroke="#be785e" stroke-width="2.6" fill="none"/>
  ${faces[pick.face]}
  ${accessories[pick.accessory]}
  </g>
  </svg>`;
}

export function avatarPreview(pick: ChibiChoices): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(chibiSvg(pick));
}

export async function exportChibi(pick: ChibiChoices): Promise<Blob> {
  const image = new Image();
  image.src = avatarPreview(pick);
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('avatar_canvas');
  ctx.drawImage(image, 0, 0, 256, 256);
  return encodeAvatarCanvas(canvas, ['image/jpeg']);
}
