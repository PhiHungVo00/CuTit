/**
 * Regenerate from the repo root: node tools/media/build-chibi-faces.mjs
 * The paths below trace the existing 256px artwork. Sharp is a build-time tool only.
 */
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const sharp = createRequire(new URL('../../apps/host-shell/package.json', import.meta.url))('sharp');
const art = new URL('../../apps/mfe-learner/src/profile/avatar-art/', import.meta.url);
const output = new URL('layers/', art);
const original = new URL('../../packages/ui/assets/cutit/cutit-chan-dung.webp', import.meta.url);
const size = 256;
const width = 128, height = 90, left = 64, top = 114;
const pixel = (x, y) => (y * size + x) * 4;

async function read(file) {
  return sharp(fileURLToPath(file === 'original' ? original : new URL(file + '.webp', art)))
    .resize(size, size).ensureAlpha().raw().toBuffer();
}

function stencil(points) {
  const mask = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [ax, ay] = points[i], [bx, by] = points[j];
      if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
    }
    mask[y * size + x] = Number(inside);
  }
  return mask;
}

function write(name, data, w, h) {
  return sharp(data, { raw: { width: w, height: h, channels: 4 } }).webp({ lossless: true })
    .toFile(fileURLToPath(new URL(name + '.webp', output)));
}

const bare = await read('bare-bare');

// Move the fringe together with its original brow line and eyes. The seam
// runs along the dark crown and temples, then around the cheeks inside the
// face. Both unedited silhouettes (including the ears) stay in place.
const fringe = stencil([[75, 98], [104, 89], [150, 89], [181, 98], [199, 113], [201, 137],
  [195, 156], [184, 173], [176, 184], [156, 196], [128, 202], [101, 196], [81, 185],
  [72, 175], [64, 162], [58, 148], [53, 135], [59, 122]]);
function bareFringe(painted) {
  const result = Buffer.from(bare);
  for (let y = 84; y < 206; y++) for (let x = 48; x <= 204; x++) {
    const i = pixel(x, y);
    if (bare[i + 3] < 245 || painted[i + 3] < 245) continue;
    let weight = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) weight += fringe[(y + dy) * size + x + dx];
    for (let c = 0; c < 3; c++) result[i + c] = bare[i + c] + Math.round((painted[i + c] - bare[i + c]) * weight / 49);
  }
  return result;
}

// Contours enclose the strokes and their antialiasing. At the temples and
// brow line the vertices follow the gap between hair and eyes, by hairstyle.
const eyeContours = {
  classic: [
    [[83,134],[98,132],[106,135],[111,143],[113,160],[110,168],[103,173],[90,174],[79,170],[74,165],[71,158],[70,149],[74,141]],
    [[154,134],[167,131],[175,135],[182,142],[185,153],[184,160],[179,167],[168,173],[153,174],[146,170],[143,160],[143,149],[148,139]]
  ],
  straight: [
    [[87,134],[99,132],[107,135],[112,143],[114,162],[111,169],[104,175],[91,175],[80,171],[74,165],[71,155],[72,147],[78,140]],
    [[156,134],[168,132],[176,135],[183,141],[188,152],[188,158],[185,165],[178,171],[166,175],[152,174],[146,166],[145,153],[147,142]]
  ],
  bare: [
    [[87,140],[101,139],[107,141],[112,147],[114,162],[113,171],[106,177],[94,178],[83,175],[77,170],[74,163],[73,155],[77,147]],
    [[153,140],[169,139],[174,141],[181,148],[184,156],[185,162],[181,171],[172,176],[153,178],[147,174],[144,166],[144,151],[148,144]]
  ],
  bob: [
    [[88,139],[102,138],[109,142],[112,148],[114,162],[113,170],[106,176],[92,177],[84,174],[80,170],[77,164],[76,157],[74,153],[79,145]],
    [[152,139],[164,138],[169,141],[176,147],[180,154],[180,162],[178,168],[167,174],[150,176],[145,171],[142,161],[142,149],[147,142]]
  ],
  long: [
    [[89,136],[103,134],[109,138],[112,143],[114,157],[113,165],[107,171],[98,174],[87,171],[80,167],[76,161],[75,152],[77,145],[83,139]],
    [[153,137],[164,135],[170,138],[175,142],[180,148],[180,157],[177,164],[171,169],[161,173],[151,173],[144,168],[142,157],[143,146],[148,140]]
  ],
  pony: [
    [[91,134],[103,132],[109,135],[113,142],[115,155],[114,163],[108,170],[101,173],[90,173],[84,169],[80,165],[79,161],[79,158],[78,156],[78,148],[79,145],[83,140],[87,137]],
    [[153,132],[161,132],[167,134],[172,137],[177,141],[180,147],[180,158],[179,162],[176,166],[169,170],[161,174],[153,174],[147,169],[142,161],[140,151],[142,143],[146,137]]
  ],
  braids: [
    [[91,134],[102,132],[109,137],[112,143],[113,153],[113,162],[107,169],[96,173],[87,171],[83,167],[79,162],[77,156],[77,151],[79,145],[83,140],[87,136]],
    [[152,134],[162,133],[166,135],[171,140],[175,143],[178,149],[179,154],[178,159],[174,166],[167,171],[152,173],[146,169],[142,162],[141,155],[143,145],[146,139]]
  ]
};
const sideRightEye = [[154,135],[161,134],[174,134],[182,142],[185,153],[184,160],[179,167],[168,173],
  [153,174],[146,170],[143,160],[143,149],[148,139]];

const mouthContour = ([x, y]) => [[-19,-6],[-11,-10],[11,-10],[19,-6],[19,3],[16,12],[8,18],[-7,19],[-15,14],[-19,4]]
  .map(([dx, dy]) => [x + dx, y + dy]);
// Only the exposed sections. Any eyebrow hidden by the fringe stays masked
// by the hair in the source; in particular, straight fringe has no free brow.
const brows = {
  classic: [[[90,122],[102,120],[107,124],[109,129],[97,127],[88,129]], [[147,120],[155,119],[164,122],[168,127],[151,127]]],
  side: [[[86,123],[96,119],[103,121],[106,127],[96,126],[84,130]]],
  wave: [[[83,124],[95,120],[105,123],[109,128],[98,127],[83,131]], [[151,123],[156,119],[164,118],[172,125],[155,128]]],
  straight: [],
  bare: [[[88,127],[99,125],[105,129],[106,133],[96,131],[88,134]], [[150,127],[159,124],[164,127],[168,131],[153,132]]],
  bob: [[[91,123],[99,122],[104,126],[105,130],[92,130]], [[150,125],[157,124],[164,129],[164,132],[153,131]]],
  long: [[[91,118],[100,117],[106,121],[108,127],[92,125]], [[150,119],[157,117],[164,123],[164,127],[152,126]]],
  pony: [[[94,122],[103,120],[113,123],[114,129],[106,129],[92,128]], [[146,121],[154,118],[164,120],[166,127],[155,125],[146,129]]],
  braids: [[[97,121],[103,120],[110,123],[110,128],[100,126],[94,127]], [[153,121],[162,120],[168,124],[170,128],[161,127],[153,126]]]
};

const isSkin = (src, i) => src[i + 3] >= 245 && src[i] >= 214 && src[i] - src[i + 2] >= 25 &&
  src[i] - src[i + 1] >= 18 && src[i] - src[i + 1] < 68;
const limit = (value) => Math.max(0, Math.min(1, value));

function skinSamples(src, mask, x, y) {
  const color = [0, 0, 0];
  let total = 0;
  for (let dy = -24; dy <= 24; dy++) for (let dx = -24; dx <= 24; dx++) {
    const i = pixel(x + dx, y + dy);
    if (mask[i / 4] || !isSkin(src, i)) continue;
    const weight = 1 / (6 + dx * dx + dy * dy) ** 2;
    for (let c = 0; c < 3; c++) color[c] += src[i + c] * weight;
    total += weight;
  }
  if (!total) throw new Error(`No nearby skin at ${x},${y}`);
  return color.map((channel) => Math.round(channel / total));
}

function clean(src, points, feather = 0) {
  const mask = stencil(points);
  const layer = Buffer.alloc(src.length);
  for (let y = top; y < top + height; y++) for (let x = left; x < left + width; x++) {
    const i = pixel(x, y);
    if (!mask[i / 4]) continue;
    const color = skinSamples(src, mask, x, y);
    // The soft transition stays within the stencil, including at the cheeks.
    const distance = Math.max(...color.map((channel, c) => Math.abs(channel - src[i + c])));
    let opacity = isSkin(src, i) ? limit((distance - 4) / 19) : 1;
    if (feather) {
      let covered = 0;
      for (let dy = -feather; dy <= feather; dy++) for (let dx = -feather; dx <= feather; dx++) {
        covered += mask[(y + dy) * size + x + dx];
      }
      opacity = limit((covered / (2 * feather + 1) ** 2 - .5) * 2);
    }
    for (let c = 0; c < 3; c++) layer[i + c] = color[c];
    layer[i + 3] = Math.round(opacity * 255);
  }
  return layer;
}

function paint(src, layer) {
  const result = Buffer.from(src);
  for (let i = 0; i < src.length; i += 4) {
    for (let c = 0; c < 3; c++) result[i + c] += Math.round((layer[i + c] - src[i + c]) * layer[i + 3] / 255);
  }
  return result;
}

// The source braids have flat ledges at the temples. Extend the neighboring
// hair texture along the curved inner edges of those locks.
async function braidTemples(src) {
  const mask = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">
    <path d="M 166 133 C 167.4 136.8 171 138.6 175.2 140.5 C 178 142 179.2 145.3 179.8 150 H 187 V 133 Z
      M 88.6 133 C 87.4 137 84.3 138.4 81.7 140.3 C 79.8 141.7 79.2 143.7 78 148 H 72 V 133 Z" fill="white"/>
  </svg>`)).ensureAlpha().raw().toBuffer();
  const layer = Buffer.alloc(src.length);
  for (let y = 134; y < 150; y++) for (let x = 73; x < 186; x++) {
    const i = pixel(x, y);
    if (!mask[i + 3]) continue;
    const right = x > 128;
    const texture = pixel(right ? x + 7 : x - 6, y - 4);
    // Darken the innermost pixel to continue the outline already in the source.
    const edge = 17 * (1 - mask[pixel(x + (right ? -1 : 1), y) + 3] / 255);
    for (let c = 0; c < 3; c++) layer[i + c] = Math.max(0, src[texture + c] - edge);
    const fade = right ? Math.min((186 - x) / 5, (150 - y) / 4) : Math.min((x - 73) / 4, (147 - y) / 4);
    layer[i + 3] = Math.round(mask[i + 3] * limit(Math.min(fade, (y - 133) / 3)));
  }
  return layer;
}

// Unmatte the antialiased pigment against the source's local skin. Skin
// pixels have zero opacity. Solid features keep the colors of the WebP.
function pigment(src, points) {
  const mask = stencil(points);
  const layer = Buffer.alloc(src.length);
  for (let y = top; y < top + height; y++) for (let x = left; x < left + width; x++) {
    const i = pixel(x, y);
    if (!mask[i / 4]) continue;
    const skin = skinSamples(src, mask, x, y);
    const delta = skin.map((channel, c) => src[i + c] - channel);
    const strength = Math.max(...delta.map(Math.abs));
    if (strength < 12) continue;
    const alpha = Math.max(...delta.map((d, c) => d < 0 ? -d / skin[c] : d / (255 - skin[c])));
    for (let c = 0; c < 3; c++) layer[i + c] = Math.round(skin[c] + delta[c] / alpha);
    layer[i + 3] = Math.round(alpha * 255 * limit((strength - 10) / 12));
  }
  return layer;
}

// Separate the original open eyes, smile and exposed brows from the skin
// plate so every expression can be built from the same blank face.
function splitFace(src, regions) {
  const skin = Buffer.alloc(src.length);
  const features = regions.map(() => Buffer.alloc(src.length));
  for (let i = 0; i < src.length; i += 4) {
    const owner = regions.findIndex((region) => region[i + 3] !== 0);
    if (owner < 0) continue;
    const region = regions[owner];
    const alpha = region[i + 3] / 255;
    region.copy(skin, i, i, i + 4);
    const background = [0, 1, 2].map((c) => Math.round(src[i + c] + (region[i + c] - src[i + c]) * alpha));
    const delta = background.map((value, c) => src[i + c] - value);
    if (delta.every((value) => value === 0)) continue;
    // Eyebrow strokes are reused at the same location. Copy only the affected
    // pixels back exactly, including their antialiasing next to the hairline.
    const opacity = owner === 3 ? 255 : Math.ceil(255 * Math.max(...delta.map((d, c) =>
      d < 0 ? -d / background[c] : d > 0 ? d / (255 - background[c]) : 0)));
    for (let c = 0; c < 3; c++) features[owner][i + c] = Math.round(background[c] + delta[c] * 255 / opacity);
    features[owner][i + 3] = opacity;
  }
  return [skin, ...features];
}

// Trace just the eyelids, excluding tiny sections of hair near the ears.
const laughing = await read('face-laugh');
const leftLaugh = pigment(laughing, [[74,161],[74,156],[80,148],[90,144],[97,144],[108,148],[115,155],
  [118,162],[111,164],[90,163],[74,164]]);
const rightLaugh = pigment(laughing, [[141,161],[147,151],[156,146],[171,144],[181,148],[184,157],
  [184,164],[177,165],[164,165],[142,164]]);
const wink = pigment(await read('face'), [[142,161],[149,151],[161,147],[168,147],[177,146],[181,149],[181,162],[178,166],[166,163],[146,167]]);
const surprise = pigment(await read('face-wow'), [[120,179],[125,175],[134,175],[139,180],[140,190],[136,196],[127,197],[122,193],[120,187]]);

const templates = {
  original: ['classic', [128,179], [0,0,0,0]],
  hair: ['classic', [128,180], [0,0,0,0], 'side'],
  'hair-straight': ['straight', [130,180], [1,0,2,0]],
  'hair-wave': ['classic', [128,179], [0,0,0,0], 'wave'],
  'bare-bare': ['bare', [128,183], [3,4,0,4]],
  'bare-bob': ['bob', [128,181], [4,3,-4,3]],
  'bare-long': ['long', [128,177], [4,-1,-4,-1]],
  'bare-pony': ['pony', [129,178], [5,-2,-4,-2]],
  'bare-braids': ['braids', [128,177], [5,-2,-5,-2]],
  'bare-hair': ['classic', [128,180], [0,0,0,0], 'side'],
  'bare-hair-straight': ['straight', [130,180], [1,0,2,0]],
  'bare-hair-wave': ['classic', [128,179], [0,0,0,0], 'wave'],
  green: ['classic', [128,179], [0,0,0,0]],
  'outfit-gold': ['classic', [128,179], [0,0,0,0]],
  'outfit-indigo': ['classic', [128,179], [0,0,0,0]],
  'accessory-bow': ['classic', [128,179], [0,0,0,0]],
  'accessory-flower': ['classic', [128,179], [0,0,0,0]]
};
function atlas(layers) {
  const result = Buffer.alloc(width * height * layers.length * 4);
  for (const [index, layer] of layers.entries()) {
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = pixel(x + left - layer.dx, y + top - layer.dy);
      if (!layer.data[i + 3]) continue;
      layer.data.copy(result, ((y * layers.length + index) * width + x) * 4, i, i + 4);
    }
  }
  return result;
}

await mkdir(output, { recursive: true });
for (const [name, [kind, mouth, [lx, ly, rx, ry], brow = kind]] of Object.entries(templates)) {
  const isBareShort = name.startsWith('bare-hair');
  let src = isBareShort ? bareFringe(await read(name.slice(5))) : await read(name);
  if (name === 'bare-pony') {
    // The bare source has two faint duplicate marks between the brows and eyes.
    src = paint(src, clean(src, [[109,132],[121,132],[128,136],[137,134],[145,130],[153,134],[151,137],[143,144],
      [133,144],[127,142],[115,144],[109,140]], 2));
  }
  if (isBareShort || name === 'bare-pony') await write(name, src, size, size);
  const temple = kind === 'braids' ? await braidTemples(src) : null;
  if (temple) src = paint(src, temple);
  const [leftEye, rightEye] = eyeContours[kind];
  const eyebrow = Buffer.alloc(src.length);
  for (const contour of brows[brow]) {
    const stroke = clean(src, contour);
    for (let i = 0; i < src.length; i += 4) if (stroke[i + 3]) stroke.copy(eyebrow, i, i, i + 4);
  }
  const mouthRegion = kind === 'pony'
    ? clean(src, [[108,170],[119,165],[141,165],[151,170],[151,185],[147,193],[137,201],[121,200],[110,194],[106,183]], 3)
    : clean(src, mouthContour(mouth));
  const originalLayers = splitFace(src, [clean(src, leftEye), clean(src, brow === 'side' ? sideRightEye : rightEye), mouthRegion, eyebrow]);
  if (temple) {
    // The shared skin tile carries the repair for every expression. Where
    // the eye intersects it, store the cleaned color blended over the repair.
    const [skin] = originalLayers;
    const repaired = paint(src, skin);
    for (let i = 0; i < temple.length; i += 4) {
      if (temple[i + 3]) repaired.copy(skin, i, i, i + 4);
    }
  }
  const layers = [
    ...originalLayers.map((data) => [data]),
    [wink, rx, ry], [leftLaugh, lx, ly], [rightLaugh, rx, ry],
    [surprise, mouth[0] - 128, mouth[1] - 179]
  ].map(([data, dx = 0, dy = 0]) => ({ data, dx, dy }));
  await write(name + '-face', atlas(layers), width * layers.length, height);
}


