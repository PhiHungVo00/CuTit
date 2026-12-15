import { CU_PORTRAIT } from '@vietlearning/ui/cu';
import { encodeAvatarCanvas } from './compressAvatar';

export const avatarLayers = ['hair', 'face', 'outfit', 'accessory', 'backdrop'] as const;
export type AvatarLayer = (typeof avatarLayers)[number];
export type Choice = 0 | 1 | 2 | 3;
export type ChibiChoices = Record<AvatarLayer, Choice>;
export const avatarChoices = [0, 1, 2, 3] as const;
export const initialChibi: ChibiChoices = { hair: 0, face: 0, outfit: 0, accessory: 0, backdrop: 0 };
export const avatarPresets = [initialChibi, { ...initialChibi, outfit: 1 }, { ...initialChibi, accessory: 1 }] as const;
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
  flower: new URL('./avatar-art/accessory-flower.webp', import.meta.url).href
};
type Art = keyof typeof images;
const SIZE = 256;
const hairArt = [null, 'side', 'straight', 'wave'] as const;
const faceArt = [null, 'wink', 'laugh', 'wonder'] as const;
const outfitArt = [null, 'green', 'indigo', 'ochre'] as const;
const accessoryArt = [null, 'glasses', 'bow', 'flower'] as const;
type Box = readonly [left: number, top: number, right: number, bottom: number];
const rightEye: Box = [.535, .528, .742, .69];
const leftEye: Box = [.266, .523, .455, .69];
const smile: Box = [.417, .67, .585, .794];
const faceBoxes = { wink: [rightEye], laugh: [leftEye, rightEye], wonder: [smile] } as const;
const hatBoxes = { bow: [.653, .188, .865, .371], flower: [.604, .166, .79, .31] } as const;

export function avatarPlan(pick: ChibiChoices) {
  const hair = hairArt[pick.hair], face = faceArt[pick.face], outfit = outfitArt[pick.outfit], accessory = accessoryArt[pick.accessory];
  // Dùng nguyên chân dung hay ảnh mẫu khi chỉ chọn một lớp. Tổ hợp lấy các mảnh từ cùng bộ raster này.
  const art: Art = hair ?? face ?? accessory ?? outfit ?? 'original';
  return {
    art,
    face: art !== face ? face : null,
    outfit: art !== outfit ? outfit : null,
    accessory: art !== accessory ? accessory : null,
    backdrop: backdropColors[pick.backdrop]
  };
}

export function sameChoices(a: ChibiChoices, b: ChibiChoices): boolean {
  return avatarLayers.every((key) => a[key] === b[key]);
}

export function changeChoice(pick: ChibiChoices, layer: AvatarLayer, choice: Choice): ChibiChoices {
  return { ...pick, [layer]: choice };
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

function canvas2d() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('avatar_canvas');
  return { canvas, ctx };
}

// Hai mảnh lấy từ cùng bộ bitmap, cùng tỉ lệ khuôn. Mép hòa mềm 2px chỉ nằm trong vùng cố định.
const blendPatch = (
  into: CanvasRenderingContext2D,
  image: HTMLImageElement,
  box: Box,
  axes: 'top' | 'all' | 'hat'
) => {
  const { canvas, ctx } = canvas2d();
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
  const [base, face, outfit, accessory] = await Promise.all([
    bitmap(plan.art),
    plan.face ? bitmap(plan.face) : null,
    plan.outfit ? bitmap(plan.outfit) : null,
    plan.accessory && plan.accessory !== 'glasses' ? bitmap(plan.accessory) : null
  ]);
  const { canvas, ctx } = canvas2d();
  if (opaque) {
    ctx.fillStyle = plan.backdrop;
    ctx.fillRect(0, 0, SIZE, SIZE);
  }
  ctx.drawImage(base, 0, 0, SIZE, SIZE);
  if (face && plan.face) for (const box of faceBoxes[plan.face]) blendPatch(ctx, face, box, 'all');
  if (outfit) blendPatch(ctx, outfit, [0, .803, 1, 1], 'top');
  if (plan.accessory === 'glasses') frames(ctx);
  else if (accessory && plan.accessory) blendPatch(ctx, accessory, hatBoxes[plan.accessory], 'hat');
  return canvas;
}

export function initialAvatarImage(pick: ChibiChoices): string {
  return images[avatarPlan(pick).art];
}

export async function avatarImage(pick: ChibiChoices): Promise<string> {
  const plan = avatarPlan(pick);
  if (!plan.face && !plan.outfit && !plan.accessory) {
    await bitmap(plan.art);
    return images[plan.art];
  }
  return (await composite(plan, false)).toDataURL('image/png');
}

export async function exportChibi(pick: ChibiChoices): Promise<Blob> {
  return encodeAvatarCanvas(await composite(avatarPlan(pick), true), ['image/jpeg']);
}
