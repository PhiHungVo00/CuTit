import { CU_PORTRAIT } from '@vietlearning/ui/cu';
import { encodeAvatarCanvas } from './compressAvatar';
import { blouseLayer, canvas2d, dyeShirt, hairDecoration, hatLayer, hatRear, scarfLayer, snugHatDecoration } from './rasterLayers';

export const avatarLayers = ['hair', 'face', 'outfit', 'accessory', 'backdrop'] as const;
export const avatarToggles = ['hat', 'scarf', 'glasses'] as const;
export type AvatarLayer = (typeof avatarLayers)[number];
export type AvatarToggle = (typeof avatarToggles)[number];
type Four = 0 | 1 | 2 | 3;
export type ChibiChoices = {
  hair: Four | 4 | 5 | 6 | 7;
  face: Four;
  outfit: Four | 4;
  accessory: 0 | 1 | 2;
  backdrop: Four;
} & Record<AvatarToggle, boolean>;
const four = [0, 1, 2, 3] as const;
export const avatarChoices: Record<AvatarLayer, readonly number[]> = {
  hair: [...four, 4, 5, 6, 7], face: four, outfit: [...four, 4], accessory: [0, 1, 2], backdrop: four
};
export const initialChibi: ChibiChoices = { hair: 0, face: 0, outfit: 0, accessory: 0, backdrop: 0, hat: true, scarf: true, glasses: false };
// Đây là mẫu hình có thể sửa tiếp. Không ghi thông tin giới tính lên hồ sơ.
export const avatarPresets = [
  initialChibi,
  { ...initialChibi, hair: 5, outfit: 4, backdrop: 2, hat: false, scarf: false },
  { ...initialChibi, outfit: 1 },
  { ...initialChibi, glasses: true }
] as const;
export const backdropColors = ['#e6eee0', '#faecd4', '#ece8f3', '#e0edf4'] as const;

const images = {
  original: CU_PORTRAIT,
  side: new URL('./avatar-art/hair.webp', import.meta.url).href,
  wink: new URL('./avatar-art/face.webp', import.meta.url).href,
  green: new URL('./avatar-art/green.webp', import.meta.url).href,
  glasses: new URL('./avatar-art/glasses.webp', import.meta.url).href,
  straight: new URL('./avatar-art/hair-straight.webp', import.meta.url).href,
  wave: new URL('./avatar-art/hair-wave.webp', import.meta.url).href,
  laugh: new URL('./avatar-art/face-laugh.webp', import.meta.url).href,
  wonder: new URL('./avatar-art/face-wow.webp', import.meta.url).href,
  indigo: new URL('./avatar-art/outfit-indigo.webp', import.meta.url).href,
  ochre: new URL('./avatar-art/outfit-gold.webp', import.meta.url).href,
  bow: new URL('./avatar-art/accessory-bow.webp', import.meta.url).href,
  flower: new URL('./avatar-art/accessory-flower.webp', import.meta.url).href,
  bare: new URL('./avatar-art/bare-bare.webp', import.meta.url).href,
  bob: new URL('./avatar-art/bare-bob.webp', import.meta.url).href,
  long: new URL('./avatar-art/bare-long.webp', import.meta.url).href,
  pony: new URL('./avatar-art/bare-pony.webp', import.meta.url).href,
  braids: new URL('./avatar-art/bare-braids.webp', import.meta.url).href,
  blouse: new URL('./avatar-art/bare-blouse.webp', import.meta.url).href,
  hat: new URL('./avatar-art/bare-hat.webp', import.meta.url).href
};
type Art = keyof typeof images;
const SIZE = 256;
const shortHair: readonly (Art | null)[] = [null, 'side', 'straight', 'wave'];
const bareHair = ['bare', 'bare', 'bare', 'bare', 'bob', 'long', 'pony', 'braids'] as const;
const faceArt = [null, 'wink', 'laugh', 'wonder'] as const;
const outfitArt = [null, 'green', 'indigo', 'ochre', 'blouse'] as const;
const accessoryArt = [null, 'bow', 'flower'] as const;
const tint = {
  green: [-37, 17, -3], indigo: [-90, -18, 48], ochre: [45, 36, -8]
} as const;
type Box = readonly [left: number, top: number, right: number, bottom: number];
const rightEye: Box = [.535, .528, .742, .69];
const leftEye: Box = [.266, .523, .455, .69];
const smile: Box = [.417, .67, .585, .794];
const faceBoxes = { wink: [rightEye], laugh: [leftEye, rightEye], wonder: [smile] } as const;
const hatBoxes = { bow: [.653, .188, .865, .371], flower: [.604, .166, .79, .31] } as const;

export function avatarPlan(pick: ChibiChoices) {
  const short = shortHair[pick.hair] ?? null;
  const face = faceArt[pick.face], outfit = outfitArt[pick.outfit], accessory = accessoryArt[pick.accessory];
  const legacy = pick.hair < 4 && pick.hat && pick.scarf && pick.outfit !== 4;
  // Lối tắt giữ nguyên mẫu cũ khi các món gốc đều còn; lối mới bắt đầu bằng ảnh không nón/khăn.
  const art: Art = legacy ? short ?? face ?? accessory ?? (pick.glasses ? 'glasses' : null) ?? outfit ?? 'original' : bareHair[pick.hair];
  return {
    art, legacy,
    short: !legacy ? short : null,
    face: art !== face ? face : null,
    outfit: art !== outfit ? outfit : null,
    accessory: art !== accessory ? accessory : null,
    hat: pick.hat,
    snugHat: pick.hair >= 4,
    scarf: pick.scarf,
    glasses: pick.glasses && art !== 'glasses',
    backdrop: backdropColors[pick.backdrop]
  };
}

export function sameChoices(a: ChibiChoices, b: ChibiChoices): boolean {
  return [...avatarLayers, ...avatarToggles].every((key) => a[key] === b[key]);
}

export function changeChoice(pick: ChibiChoices, layer: AvatarLayer, choice: number): ChibiChoices {
  return avatarChoices[layer].includes(choice) ? { ...pick, [layer]: choice } : pick;
}

// Chỉ những lớp đã được duyệt trong xưởng. Dựng lại tại chỗ; không tải ảnh riêng của chủ Hồ sơ.
export function encodeChibi(pick: ChibiChoices): string {
  return [...avatarLayers, ...avatarToggles].map(key => Number(pick[key])).join('');
}

export function decodeChibi(code: string): ChibiChoices {
  const layers = avatarLayers.reduce((p, key, i) => changeChoice(p, key, Number(code[i])), initialChibi);
  const pick = { ...layers, hat: code[5] === '1', scarf: code[6] === '1', glasses: code[7] === '1' };
  if (encodeChibi(pick) !== code) throw new Error('invalid_chibi');
  return pick;
}

const decoded = new Map<Art, Promise<HTMLImageElement>>();
function bitmap(key: Art) {
  let job = decoded.get(key);
  if (job) return job;
  const image = new Image();
  image.src = images[key];
  job = image.decode().then(() => image);
  decoded.set(key, job);
  void job.catch(() => { if (decoded.get(key) === job) decoded.delete(key); });
  return job;
}

// Hai mảnh lấy từ cùng bộ bitmap, cùng tỉ lệ khuôn. Mép hòa mềm 2px chỉ nằm trong vùng cố định.
const blendPatch = (
  into: CanvasRenderingContext2D,
  image: HTMLImageElement,
  box: Box,
  axes: 'top' | 'all' | 'hat'
) => {
  const { canvas, ctx } = canvas2d(SIZE);
  ctx.drawImage(image, 0, 0, SIZE, SIZE);
  const patch = ctx.getImageData(0, 0, SIZE, SIZE);
  const [x0, y0, x1, y1] = box.map((i) => i * SIZE);
  // Nơ/hoa chỉ tô trên rơm vàng trong ảnh nền, không đè đường viền nón hay chạm tóc.
  const hat = axes === 'hat' ? into.getImageData(0, 0, SIZE, SIZE).data : null;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const d = axes === 'top' ? y - y0 : Math.min(x - x0, y - y0, x1 - x, y1 - y);
    const i = (y * SIZE + x) * 4;
    const tint = hat ? Math.min(
      (hat[i] - 162) / 26, (hat[i] - hat[i + 1] - 12) / 16,
      (hat[i + 1] - hat[i + 2] - 8) / 16, hat[i + 3] / 255
    ) : 1;
    patch.data[i + 3] *= Math.max(0, Math.min(d / 2, tint, 1));
  }
  ctx.putImageData(patch, 0, 0);
  into.drawImage(canvas, 0, 0);
};

// Lớp gọng mảnh cùng vị trí/màu mẫu đã duyệt, chỉ thêm khi phối với mái khác hoặc nháy mắt.
function frames(g: CanvasRenderingContext2D) {
  g.save();
  g.scale(SIZE, SIZE);
  g.beginPath();
  g.ellipse(.369, .606, .09, .087, 0, 0, 2 * Math.PI);
  g.moveTo(.711, .606);
  g.ellipse(.623, .606, .088, .087, 0, 0, 2 * Math.PI);
  g.moveTo(.458, .606);
  g.bezierCurveTo(.482, .583, .514, .584, .535, .606);
  g.lineWidth = .0058;
  g.strokeStyle = '#563421';
  g.stroke();
  g.restore();
}

async function composite(plan: ReturnType<typeof avatarPlan>, opaque: boolean): Promise<HTMLCanvasElement> {
  const [base, face, outfit, accessory, source, short, hat] = await Promise.all([
    bitmap(plan.art),
    plan.face ? bitmap(plan.face) : null,
    plan.outfit && (plan.legacy || plan.outfit === 'blouse') ? bitmap(plan.outfit) : null,
    plan.accessory ? bitmap(plan.accessory) : null,
    !plan.legacy && plan.scarf ? bitmap('original') : null,
    plan.short ? bitmap(plan.short) : null,
    !plan.legacy && plan.hat ? bitmap('hat') : null
  ]);
  const { canvas, ctx } = canvas2d(SIZE);
  // Mặt trong nón nằm sau tóc; vành trước được đặt lại ở trên tóc sau cùng.
  if (hat) hatRear(ctx, hat, SIZE, plan.snugHat);
  ctx.drawImage(base, 0, 0, SIZE, SIZE);
  if (short) blendPatch(ctx, short, [.283, .359, .734, .534], 'all');
  if (face && plan.face) for (const box of faceBoxes[plan.face]) blendPatch(ctx, face, box, 'all');
  if (plan.legacy) {
    if (outfit) blendPatch(ctx, outfit, [0, .803, 1, 1], 'top');
  } else {
    if (plan.outfit === 'blouse' && outfit) blouseLayer(ctx, outfit, SIZE);
    else if (plan.outfit && plan.outfit !== 'blouse') dyeShirt(ctx, SIZE, tint[plan.outfit]);
    if (source && plan.scarf) scarfLayer(ctx, source, SIZE);
    if (hat) hatLayer(ctx, hat, SIZE, plan.snugHat);
  }
  if (accessory && plan.accessory) {
    if (plan.hat && plan.snugHat) snugHatDecoration(ctx, accessory, SIZE, plan.accessory === 'flower');
    else if (plan.hat) blendPatch(ctx, accessory, hatBoxes[plan.accessory], 'hat');
    else hairDecoration(ctx, accessory, SIZE, plan.accessory === 'flower');
  }
  if (plan.glasses) frames(ctx);
  // Tóc không nón có phần trống trên đầu, căn giữa sau khi ghép đồng nhất cả xem trước và ảnh lưu.
  if (!opaque && plan.hat) return canvas;
  const result = canvas2d(SIZE);
  if (opaque) {
    result.ctx.fillStyle = plan.backdrop;
    result.ctx.fillRect(0, 0, SIZE, SIZE);
  }
  result.ctx.drawImage(canvas, 0, plan.hat ? 0 : -Math.round(SIZE * .075));
  return result.canvas;
}

export function initialAvatarImage(pick: ChibiChoices): string {
  return images[avatarPlan(pick).art];
}

export async function avatarImage(pick: ChibiChoices): Promise<string> {
  const plan = avatarPlan(pick);
  if (plan.legacy && !plan.face && !plan.outfit && !plan.accessory && !plan.glasses) {
    await bitmap(plan.art);
    return images[plan.art];
  }
  return (await composite(plan, false)).toDataURL('image/png');
}

export async function exportChibi(pick: ChibiChoices): Promise<Blob> {
  return encodeAvatarCanvas(await composite(avatarPlan(pick), true), ['image/jpeg']);
}
