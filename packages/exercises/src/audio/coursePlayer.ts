/**
 * Phát âm thanh khóa học (GĐ2, D9): ưu tiên tệp theo miền, rồi tệp giọng Bắc cùng gói và cuối cùng là TTS của máy.
 * Gói tải theo unit vào Cache Storage để nghe ngoại tuyến.
 *   manifest: <gateway>/audio/packs/<gói>-<miền>.json   tệp: <gateway>/audio/<sha256>.wav
 * Không chặn bài học: mọi lỗi mạng/cache đều im lặng và rơi về TTS của máy.
 */
import { getDeviceSpeech } from '@vietlearning/native';
import { acquireAudio } from '@vietlearning/shared/audio/focus';
import { learnerStore, SLOW_FACTOR, speechRate } from '@vietlearning/state';
import { readPack, packBaseUrl, openPackCache, packCacheName } from '../packStorage';

export type Dialect = 'north' | 'central' | 'south';
export const AUDIO_CACHE = packCacheName('audio');
/** Nút 🐢 đọc chậm (D9 mục 6): âm thanh dựng sẵn đọc ở tốc độ tự nhiên, hơi nhanh với người mới */
export const SLOW_RATE = SLOW_FACTOR;

export interface PlayOptions {
  slow?: boolean;
}

type AudioItems = Record<string, string>;
type PackVariants = Partial<Record<Dialect, AudioItems>>;
const packs = new Map<string, PackVariants>();
const KEY_RE = /^[a-f0-9]{64}$/;
const normalizeText = (text: string) => text.normalize('NFC').trim();

function audioItems(files: [string, unknown][]): Record<string, string> {
  const items: Record<string, string> = Object.create(null);
  for (const [text, key] of files) {
    if (typeof key === 'string' && KEY_RE.test(key)) items[normalizeText(text)] = key;
  }
  return items;
}

const commonPacks = new Map<Dialect, Promise<Record<string, string> | undefined>>();

export async function commonAudioKey(text: string, dialect: Dialect): Promise<string | undefined> {
  let pending = commonPacks.get(dialect);
  if (!pending) {
    pending = readPack('audio', `chung-${dialect}`).then((manifest) => {
      if (manifest) return audioItems(manifest.files);
    }).catch(() => undefined);
    commonPacks.set(dialect, pending);
    // Lỗi mạng có thể phục hồi ở lượt sau.
    void pending.then((items) => { if (!items) commonPacks.delete(dialect); });
  }
  return (await pending)?.[normalizeText(text)];
}

export async function downloadedAudioKey(text: string, dialect: Dialect): Promise<string | undefined> {
  const normalized = normalizeText(text);
  const loaded = findRegionalKey(normalized, dialect, packs.values());
  if (loaded) return loaded;
  const cache = await openPackCache('audio');
  if (!cache) return;
  const prefix = `${await packBaseUrl()}/audio/packs/`;
  const suffix = `-${dialect}.json`;
  for (const request of await cache.keys()) {
    if (!request.url.startsWith(prefix) || !request.url.endsWith(suffix) || request.url === `${prefix}chung${suffix}`) continue;
    const manifest = await cache.match(request);
    const key = (await manifest?.json())?.items?.[normalized];
    if (typeof key === 'string' && KEY_RE.test(key)) return key;
  }
}

export async function audioFile(key: string) {
  const url = `${await packBaseUrl()}/audio/${key}.wav`;
  const cached = await (await openPackCache('audio'))?.match(url);
  return { url, cached };
}

async function readAudioPack(pack: string, dialect: Dialect) {
  try {
    const manifest = await readPack('audio', `${pack}-${dialect}`);
    if (manifest) return { ...manifest, items: audioItems(manifest.files) };
  } catch {
    // Gói hỏng hoặc chưa tải được. Người học vẫn có thể tiếp tục bài.
  }
}

async function cacheFiles(manifest: Awaited<ReturnType<typeof readAudioPack>>, preferred?: AudioItems): Promise<number> {
  if (!manifest?.cache) return 0;
  const { base, cache, items } = manifest;
  try {
    let ready = 0;
    const keys = Object.entries(items).filter(([text]) => !preferred?.[text]).map(([, key]) => key);
    for (const key of new Set(keys)) {
      const fileUrl = `${base}/${key}.wav`;
      if (await cache.match(fileUrl)) ready++;
      else
        await cache
          .add(fileUrl)
          .then(() => ready++)
          .catch(() => undefined);
    }
    return ready;
  } catch {
    return 0;
  }
}

/** Tải gói đã chọn và các tệp Bắc còn thiếu trong cùng gói. Trả số tệp offline của miền đã chọn. */
export async function prefetchPack(pack: string, dialect: Dialect): Promise<number> {
  const variants = packs.get(pack) ?? {};
  packs.set(pack, variants);
  const north = dialect === 'north' ? undefined : readAudioPack(pack, 'north');
  const preferred = await readAudioPack(pack, dialect);
  variants[dialect] = preferred?.items ?? variants[dialect] ?? audioItems([]);
  const [ready] = await Promise.all([
    cacheFiles(preferred),
    north?.then((fallback) => {
      if (fallback) variants.north = fallback.items;
      return cacheFiles(fallback, variants[dialect]);
    }),
  ]);
  return ready;
}

function findRegionalKey(text: string, dialect: Dialect, variants: Iterable<PackVariants>): string | undefined {
  for (const pack of variants) {
    const key = pack[dialect]?.[text];
    if (key) return key;
  }
}

/** Ưu tiên miền đã chọn, rồi tìm bản Bắc của các gói đã nạp cho miền đó. */
export function findAudioKey(text: string, dialect: Dialect): string | undefined {
  const normalized = normalizeText(text);
  const preferred = findRegionalKey(normalized, dialect, packs.values());
  if (preferred || dialect === 'north') return preferred;
  for (const pack of packs.values()) {
    const fallback = pack[dialect] && pack.north?.[normalized];
    if (fallback) return fallback;
  }
}

let current: HTMLAudioElement | null = null;
/** Giữ "đang phát âm bài học" với điều phối âm thanh (nhạc nền tự dừng). */
let release: (() => void) | null = null;

function endHold(): void {
  release?.();
  release = null;
}

// Chỉ nút nghe thay tranh truyền tín hiệu: không dùng URL chưa kiểm tra hoặc giọng máy.
async function playFile(key: string, rate: number, picture?: AbortSignal): Promise<boolean> {
  try {
    const { url, cached } = await audioFile(key);
    if (picture) {
      if (!cached?.ok || picture.aborted) return false;
      const digest = await crypto.subtle.digest('SHA-256', await cached.clone().arrayBuffer());
      if (Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('') !== key) return false;
    }
    const blob = await cached?.blob();
    if (picture?.aborted) return false;
    const src = blob ? URL.createObjectURL(blob) : url;
    current?.pause();
    endHold();
    const audio = new Audio(src);
    // trình duyệt giữ cao độ khi đổi tốc độ (mặc định đã bật; đặt rõ để thanh điệu không bị méo)
    audio.preservesPitch = true;
    audio.playbackRate = rate;
    current = audio;
    const mine = acquireAudio('lesson-audio');
    release = mine;
    try {
      await new Promise<void>((resolve, reject) => {
        if (picture) picture.onabort = () => { audio.pause(); reject(); };
        audio.onended = () => resolve();
        audio.onerror = () => reject(new Error('audio'));
        audio.play().catch(reject);
      });
    } finally {
      if (picture) picture.onabort = null;
      mine();
      if (release === mine) release = null;
      if (cached) URL.revokeObjectURL(src);
    }
    return true;
  } catch {
    return false;
  }
}

/** Riêng tranh Nhập môn: chỉ nghe tệp đã tải và xác minh từ gói Nguyên âm hoặc Phụ âm. */
export async function playIntroPicture(text: string, signal: AbortSignal, dialect = learnerStore.getState().preferences.dialect): Promise<boolean> {
  const normalized = normalizeText(text);
  const introPacks = [packs.get('u0a') ?? {}, packs.get('u0c') ?? {}];
  const key = findRegionalKey(normalized, dialect, introPacks) ?? findRegionalKey(normalized, 'north', introPacks);
  return !!key && playFile(key, 1, signal);
}

/** Mỗi lần nhấn là một yêu cầu riêng, không để phản hồi cũ ghi đè lần thử mới. */
export function requestIntroPicture(text: string, setUnavailable: (failed: boolean) => void, dialect?: Dialect) {
  const request = new AbortController();
  setUnavailable(false);
  void playIntroPicture(text, request.signal, dialect).then(played => {
    if (!request.signal.aborted) setUnavailable(!played);
  });
  return request;
}

/** Đọc một từ/câu của khóa học theo miền đang chọn (tệp dựng sẵn) hoặc bằng TTS của máy. */
export async function playText(text: string, dialect: Dialect = learnerStore.getState().preferences.dialect, opts: PlayOptions = {}): Promise<void> {
  const slow = opts.slow ? SLOW_RATE : 1;
  const key = findAudioKey(text, dialect);
  if (key && (await playFile(key, slow))) return;
  await getDeviceSpeech()
    .speak(text, { rate: speechRate(0.85 * slow) })
    .catch(() => undefined);
}

/** Dừng âm thanh đang phát (rời bài truyện giữa chừng) */
export function stopPlayback(): void {
  current?.pause();
  current = null;
  endHold();
  void getDeviceSpeech()
    .stop()
    .catch(() => undefined);
}

/** chỉ cho test */
export function _resetPacks(): void {
  packs.clear();
}
