// Chung nguồn Đồng lúa cho các bề mặt logo, không chỉnh ảnh splash.
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const host = join(root, 'apps/host-shell');
const res = join(host, 'android/app/src/main/res');
const portrait = join(root, 'docs/thiet-ke/nhan-vat/cutit-icon-dong-lua.webp');

// Tọa độ theo cửa sổ 72dp: giữ màu và hình nền mẫu Đồng lúa.
// Lớp adaptive 108dp kéo dài trời/đất mỗi phía thêm 18dp cho parallax.
const page = 1024;
const extended = 1536;
const inset = (extended - page) / 2;
const scene = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-256 -256 1536 1536">
  <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="730" gradientUnits="userSpaceOnUse">
    <stop stop-color="#bfe6f2"/><stop offset="1" stop-color="#fff3d6"/>
  </linearGradient></defs>
  <path d="M-256-256H1280V1280H-256Z" fill="url(#sky)"/>
  <circle cx="764" cy="240" r="82" fill="#ffd36b"/>
  <path d="M-256 758C-45 704-63 657 0 640C180 570 305 575 430 660C604 782 791 758 1024 600C1132 527 1216 543 1280 560V1280H-256Z" fill="#a9d38a"/>
  <path d="M-256 922C-99 851-32 792 0 779C168 703 294 696 511 758C678 806 879 876 1024 746C1139 644 1222 675 1280 711V1280H-256Z" fill="#6db36d"/>
</svg>`);

const width = 744;
const character = await sharp(portrait).resize({ width, kernel: 'lanczos3' }).png().toBuffer({ resolveWithObject: true });
const foreground = await sharp({ create: { width: extended, height: extended, channels: 4, background: '#00000000' } })
  .composite([{ input: character.data, left: (extended - width) / 2, top: inset + page - character.info.height }])
  .png().toBuffer();
const background = await sharp(scene, { density: 72 }).resize(extended, extended).png().toBuffer();
const composite = await sharp(background).composite([{ input: foreground }]).removeAlpha().png().toBuffer();
const face = await sharp(composite)
  .extract({ left: inset, top: inset, width: page, height: page })
  .png().toBuffer();

const write = async (path, data) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
};
const png = (data, size) => sharp(data).resize(size, size, { kernel: 'lanczos3' }).png({ compressionLevel: 9 }).toBuffer();
const square = (size) => png(face, size);
const circle = (size) => {
  const r = size / 2;
  return sharp(face)
    .resize(size, size, { kernel: 'lanczos3' })
    .ensureAlpha()
    .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${r}" cy="${r}" r="${r}"/></svg>`), blend: 'dest-in' }])
    .png({ compressionLevel: 9 }).toBuffer();
};

for (const [dpi, legacy] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
  const dir = join(res, `mipmap-${dpi}`);
  const layer = legacy * 108 / 48;
  await write(join(dir, 'ic_launcher.png'), await square(legacy));
  await write(join(dir, 'ic_launcher_round.png'), await circle(legacy));
  await write(join(dir, 'ic_launcher_background.png'), await png(background, layer));
  await write(join(dir, 'ic_launcher_foreground.png'), await png(foreground, layer));
}

const standard = await square(192);
const apple = await square(180);
const stamp = await square(96);
for (const [target, data] of [
  ['apps/host-shell/public/icons/icon-192.png', standard],
  ['apps/host-shell/public/icons/icon-512.png', await square(512)],
  ['apps/host-shell/public/icons/maskable-512.png', await png(composite, 512)],
  ['apps/host-shell/public/icons/apple-touch-icon.png', apple],
  ['apps/host-shell/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', await square(1024)],
  ['apps/landing/public/icon-192.png', standard],
  ['apps/landing/public/apple-touch-icon.png', apple],
  ['apps/admin/public/cutit-logo.png', stamp],
]) await write(join(root, target), data);
console.log('Đã sinh logo Đồng lúa: Android (5 mật độ), AppIcon iOS, PWA, giới thiệu và quản trị.');
