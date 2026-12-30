/**
 * Bản RN của `apps/mfe-learner/src/profile/chibiArt.ts` — dùng chung quy tắc mã hóa,
 * lựa chọn, màu nền và gọi module native `CuTitChibiAvatar` để ghép đúng lớp WebP như web.
 */
import { NativeModules } from 'react-native';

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
  hair: [...four, 4, 5, 6, 7],
  face: four,
  outfit: [...four, 4],
  accessory: [0, 1, 2],
  backdrop: four,
};

export const initialChibi: ChibiChoices = {
  hair: 0,
  face: 0,
  outfit: 0,
  accessory: 0,
  backdrop: 0,
  hat: true,
  scarf: true,
  glasses: false,
};

// Mẫu hình khởi đầu có thể sửa tiếp. Không ghi thông tin giới tính lên hồ sơ.
export const avatarPresets: readonly ChibiChoices[] = [
  initialChibi,
  { ...initialChibi, hair: 5, outfit: 4, backdrop: 2, hat: false, scarf: false },
  { ...initialChibi, outfit: 1 },
  { ...initialChibi, glasses: true },
] as const;

export const backdropColors = ['#e6eee0', '#faecd4', '#ece8f3', '#e0edf4'] as const;

export function sameChoices(a: ChibiChoices, b: ChibiChoices): boolean {
  return [...avatarLayers, ...avatarToggles].every(key => a[key] === b[key]);
}

export function changeChoice(
  pick: ChibiChoices,
  layer: AvatarLayer,
  choice: number,
): ChibiChoices {
  return avatarChoices[layer].includes(choice)
    ? ({ ...pick, [layer]: choice } as ChibiChoices)
    : pick;
}

/** Thứ tự cố định khớp `ProfileChibiCode` ở contracts: tóc, nét mặt, áo, phụ kiện, nền, nón, khăn, kính. */
export function encodeChibi(pick: ChibiChoices): string {
  return [...avatarLayers, ...avatarToggles].map(key => Number(pick[key])).join('');
}

export function decodeChibi(code: string): ChibiChoices {
  const layers = avatarLayers.reduce(
    (p, key, i) => changeChoice(p, key, Number(code[i])),
    initialChibi,
  );
  const pick: ChibiChoices = {
    ...layers,
    hat: code[5] === '1',
    scarf: code[6] === '1',
    glasses: code[7] === '1',
  };
  if (encodeChibi(pick) !== code) throw new Error('invalid_chibi');
  return pick;
}

interface NativeChibiModule {
  renderPreview(code: string): Promise<string>;
  exportJpeg(code: string): Promise<string>;
}

const nativeChibi = NativeModules.CuTitChibiAvatar as NativeChibiModule | undefined;

export const hasNativeChibi = Boolean(
  nativeChibi &&
    typeof nativeChibi.renderPreview === 'function' &&
    typeof nativeChibi.exportJpeg === 'function',
);

const previewMemo = new Map<string, string>();
const previewJobs = new Map<string, Promise<string>>();

function previewKey(pick: ChibiChoices): string {
  const code = encodeChibi(pick);
  return code.slice(0, 4) + code.slice(5, 8);
}

export function getCachedChibiPreview(pick: ChibiChoices): string | undefined {
  return previewMemo.get(previewKey(pick));
}

export function renderChibiPreview(pick: ChibiChoices): Promise<string> {
  if (!nativeChibi) return Promise.reject(new Error('chibi_native_unavailable'));
  const key = previewKey(pick);
  const cached = previewMemo.get(key);
  if (cached) return Promise.resolve(cached);
  const existing = previewJobs.get(key);
  if (existing) return existing;
  const job = nativeChibi
    .renderPreview(encodeChibi(pick))
    .then(uri => {
      previewMemo.set(key, uri);
      previewJobs.delete(key);
      return uri;
    })
    .catch(err => {
      previewJobs.delete(key);
      throw err;
    });
  previewJobs.set(key, job);
  return job;
}

export function exportChibiJpegBase64(pick: ChibiChoices): Promise<string> {
  if (!nativeChibi) return Promise.reject(new Error('chibi_native_unavailable'));
  return nativeChibi.exportJpeg(encodeChibi(pick));
}
