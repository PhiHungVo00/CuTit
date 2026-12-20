/** Các mặt nạ khớp với file chân dung gốc, không tự vẽ lại nhân vật. */
type Box = readonly [number, number, number, number];
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const shirtBox: Box = [.255, .809, .748, .982];

export function canvas2d(size: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('avatar_canvas');
  return { canvas, ctx };
}

// Ô đầu khôi phục da đúng theo từng kiểu tóc. Mỗi ô sau chỉ chứa một nét
// gốc có alpha. Tất cả các ô đặt cùng vị trí trên canvas 256px.
const expressionLayers = {
  smile: [1, 2, 3],
  wink: [1, 5, 3],
  laugh: [6, 7, 3],
  wonder: [1, 2, 8]
} as const;
export function faceLayers(into: CanvasRenderingContext2D, atlas: HTMLImageElement, face: keyof typeof expressionLayers) {
  const width = 128, height = 90;
  for (const tile of [0, 4, ...expressionLayers[face]]) {
    into.drawImage(atlas, tile * width, 0, width, height, 64, 114, width, height);
  }
}

const hatFit = (snug: boolean) => snug ? { x: .035, y: .064, scale: .93 } : { x: 0, y: 0, scale: 1 };

export function hatRear(into: CanvasRenderingContext2D, image: HTMLImageElement, size: number, snug: boolean) {
  const fit = hatFit(snug);
  into.drawImage(image, fit.x * size, fit.y * size, fit.scale * size, fit.scale * size);
}

function hatShadow(into: CanvasRenderingContext2D, size: number) {
  const fit = hatFit(true);
  const { canvas, ctx } = canvas2d(size);
  ctx.save();
  ctx.translate(fit.x * size, fit.y * size);
  ctx.scale(fit.scale * size, fit.scale * size);
  ctx.beginPath();
  ctx.moveTo(.14, .413);
  ctx.bezierCurveTo(.32, .313, .449, .307, .505, .317);
  ctx.bezierCurveTo(.655, .314, .788, .389, .86, .427);
  ctx.lineWidth = .025;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(52,33,26,.29)';
  ctx.filter = 'blur(1px)';
  ctx.stroke();
  ctx.restore();
  const strokes = ctx.getImageData(0, 0, size, size);
  const hair = into.getImageData(0, 0, size, size).data;
  for (let i = 0; i < strokes.data.length; i += 4) {
    // Chỉ đổ bóng lên tóc còn nằm dưới vành, không tô thêm viền hoặc da.
    const dark = clamp((138 - Math.max(hair[i], hair[i + 1], hair[i + 2])) / 48);
    strokes.data[i + 3] *= dark * hair[i + 3] / 255;
  }
  ctx.putImageData(strokes, 0, 0);
  into.drawImage(canvas, 0, 0);
}

export function hatLayer(into: CanvasRenderingContext2D, image: HTMLImageElement, size: number, snug: boolean) {
  // Mặt ngoài của cùng một tệp nón phủ phía trên tóc; mặt trong đã nằm sau tóc.
  const fit = hatFit(snug);
  if (snug) hatShadow(into, size);
  into.save();
  into.translate(fit.x * size, fit.y * size);
  into.scale(fit.scale * size, fit.scale * size);
  into.beginPath();
  into.moveTo(0, 0);
  into.lineTo(1, 0);
  into.lineTo(1, .518);
  into.bezierCurveTo(.859, .403, .680, .301, .505, .299);
  into.bezierCurveTo(.32, .291, .147, .381, 0, .519);
  into.closePath();
  into.clip();
  into.drawImage(image, 0, 0, 1, 1);
  into.restore();
}

const fabricStrength = (r: number, g: number, b: number) =>
  Math.min(clamp((r - 78) / 48), clamp((r - g - 9) / 17), clamp((g - b - 3) / 13), clamp((236 - r) / 30));

export function dyeShirt(into: CanvasRenderingContext2D, size: number, tint: readonly [number, number, number]) {
  const pixels = into.getImageData(0, 0, size, size);
  const [x0, y0, x1, y1] = shirtBox.map((n) => n * size);
  for (let y = Math.ceil(y0); y < y1; y++) for (let x = Math.ceil(x0); x < x1; x++) {
    const i = (y * size + x) * 4;
    const r = pixels.data[i], g = pixels.data[i + 1], b = pixels.data[i + 2];
    if (pixels.data[i + 3] === 0) continue;
    const f = fabricStrength(r, g, b);
    pixels.data[i] = r + tint[0] * f;
    pixels.data[i + 1] = g + tint[1] * f;
    pixels.data[i + 2] = b + tint[2] * f;
  }
  into.putImageData(pixels, 0, 0);
}

function overlayPixels(
  into: CanvasRenderingContext2D, image: HTMLImageElement, size: number, box: Box,
  opacity: (x: number, y: number, top: Uint8ClampedArray, bottom: Uint8ClampedArray, i: number, sourceI: number) => number,
  offsetY = 0
) {
  const { canvas, ctx } = canvas2d(size);
  ctx.drawImage(image, 0, 0, size, size);
  const src = ctx.getImageData(0, 0, size, size);
  const existing = into.getImageData(0, 0, size, size).data;
  const out = ctx.createImageData(size, size);
  const [x0, y0, x1, y1] = box.map((n) => n * size);
  const offset = Math.round(offsetY * size);
  for (let y = Math.ceil(y0); y < y1 && y + offset < size; y++) for (let x = Math.ceil(x0); x < x1; x++) {
    const s = (y * size + x) * 4, i = ((y + offset) * size + x) * 4;
    const bounded = clamp(Math.min(x - x0, y - y0, x1 - x, y1 - y) / 1.5);
    const f = bounded * clamp(opacity(x / size, (y + offset) / size, src.data, existing, i, s));
    if (f === 0) continue;
    for (let c = 0; c < 3; c++) out.data[i + c] = src.data[s + c];
    out.data[i + 3] = src.data[s + 3] * f;
  }
  ctx.putImageData(out, 0, 0);
  into.drawImage(canvas, 0, 0);
}

export function blouseLayer(into: CanvasRenderingContext2D, image: HTMLImageElement, size: number) {
  // Chỉ đặt phần cổ/áo mới lên vải, giữ lọn tóc nằm trước vai.
  overlayPixels(into, image, size, [.265, .808, .745, .977], (_x, y, _top, under, i) =>
    Math.max(
      fabricStrength(under[i], under[i + 1], under[i + 2]),
      y < .875 ? clamp((under[i] - 189) / 42) * clamp((under[i] - under[i + 1] - 13) / 18) * .85 : 0
    )
  );
}

export function scarfLayer(into: CanvasRenderingContext2D, image: HTMLImageElement, size: number) {
  // Rút hoa văn caro từ khăn thật trên PNG/WebP gốc, đặt lên áo nhưng không phủ tóc tết.
  overlayPixels(into, image, size, [.303, .802, .704, .966], (x, y, top, under, i, s) => {
    const spread = Math.max(top[s], top[s + 1], top[s + 2]) - Math.min(top[s], top[s + 1], top[s + 2]);
    const check = clamp((36 - spread) / 17);
    const delta = y - .80;
    const left = x >= .403 - delta * .52 && x <= .459 - delta * .23;
    const right = x >= .547 + delta * .24 && x <= .597 + delta * .51;
    const cloth = Math.max(fabricStrength(under[i], under[i + 1], under[i + 2]), clamp((under[i] - 112) / 41) * clamp((under[i] - under[i + 2] - 10) / 20));
    return (left || right) ? check * cloth : 0;
  });
}

const decorationBox = (flower: boolean): Box => flower ? [.614, .172, .777, .303] : [.669, .187, .843, .361];

function decorationPigment(flower: boolean, pixels: Uint8ClampedArray, i: number) {
  const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
  const pink = clamp((r - g - (flower ? 32 : 43)) / 13) * clamp(((flower ? 46 : 35) - g + b) / 21);
  const leaf = flower ? clamp((g - r + 8) / 16) * clamp((g - b - 7) / 17) : 0;
  return Math.max(pink, leaf);
}

export function hairDecoration(into: CanvasRenderingContext2D, image: HTMLImageElement, size: number, flower: boolean) {
  // Chuyển đúng cánh hoa/nơ raster từ nón xuống tóc, không đưa mảng màu rơm đi theo.
  overlayPixels(into, image, size, decorationBox(flower), (_x, _y, top, under, i, s) => {
    const hair = clamp((120 - Math.max(under[i], under[i + 1], under[i + 2])) / 40);
    return decorationPigment(flower, top, s) * hair;
  }, .12);
}

export function snugHatDecoration(into: CanvasRenderingContext2D, image: HTMLImageElement, size: number, flower: boolean) {
  // Nơ/hoa đi cùng với vị trí vành đã hạ. Không chép cả mảng tóc/rơm của ảnh nguồn.
  const prop = canvas2d(size);
  overlayPixels(prop.ctx, image, size, decorationBox(flower), (_x, _y, top, _under, _i, s) => decorationPigment(flower, top, s));
  const fit = hatFit(true);
  into.drawImage(prop.canvas, fit.x * size, fit.y * size, fit.scale * size, fit.scale * size);
}
