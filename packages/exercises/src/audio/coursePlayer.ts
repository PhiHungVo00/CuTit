/**
 * Phát âm thanh khóa học (GĐ2, D9): ưu tiên tệp dựng sẵn theo miền (giọng Bắc/Trung/Nam), thiếu thì dùng TTS
 * của máy (một giọng chung). Gói tải theo unit vào Cache Storage => học offline vẫn nghe được.
 *   manifest: <gateway>/audio/packs/<gói>-<miền>.json   tệp: <gateway>/audio/<sha256>.wav
 * Bài học thường có thể dùng TTS của máy; nút có nhãn miền cụ thể chỉ dùng bản thu đúng miền.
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
  signal?: AbortSignal;
  /** Nút có nhãn miền cụ thể: không dùng TTS chung hoặc âm thanh của miền khác. */
  exact?: boolean;
}

interface Pack {
  dialect: Dialect;
  items: Record<string, string>;
}

const packs = new Map<string, Pack>();
const KEY_RE = /^[a-f0-9]{64}$/;
const validKey = (key: unknown): key is string => typeof key === 'string' && KEY_RE.test(key);
const normalizeText = (text: string) => text.normalize('NFC').trim();
type PreviewAudio = (text: string, dialect: Dialect, signal?: AbortSignal) => Promise<Blob | undefined>;
let previewAudio: PreviewAudio | undefined;

export function registerPreviewAudio(load: PreviewAudio) {
  previewAudio = load;
  return () => { if (previewAudio === load) previewAudio = undefined; };
}

function audioItems(files: [string, unknown][]): Record<string, string> {
  const items: Record<string, string> = Object.create(null);
  for (const [text, key] of files) {
    if (validKey(key)) items[normalizeText(text)] = key;
  }
  return items;
}

const commonPacks = new Map<Dialect, Promise<Record<string, string> | undefined>>();

export async function commonAudioKey(text: string, dialect: Dialect): Promise<string | undefined> {
  let pending = commonPacks.get(dialect);
  if (!pending) {
    pending = readPack('audio', `chung-${dialect}`).then(manifest => manifest && audioItems(manifest.files)).catch(() => undefined);
    commonPacks.set(dialect, pending);
    // Lỗi mạng có thể phục hồi ở lượt sau.
    void pending.then(items => { if (!items) commonPacks.delete(dialect); });
  }
  return (await pending)?.[normalizeText(text)];
}

export async function downloadedAudioKey(text: string, dialect: Dialect): Promise<string | undefined> {
  const loaded = findAudioKey(text, dialect);
  if (loaded) return loaded;
  const cache = await openPackCache('audio');
  if (!cache) return;
  const prefix = `${await packBaseUrl()}/audio/packs/`;
  const suffix = `-${dialect}.json`;
  for (const request of await cache.keys()) {
    if (request.url.startsWith(prefix) && request.url.endsWith(suffix) && request.url !== `${prefix}chung${suffix}`) {
      const manifest = await cache.match(request);
      const key = (await manifest?.json())?.items?.[normalizeText(text)];
      if (validKey(key)) return key;
    }
  }
}

export async function audioFile(key: string) {
  const url = `${await packBaseUrl()}/audio/${key}.wav`;
  const cached = await (await openPackCache('audio'))?.match(url);
  return { url, cached };
}

/**
 * Tải gói của một unit cho một miền (mạng trước, mất mạng thì đọc bản đã lưu) rồi lưu các tệp chưa có.
 * Trả số tệp sẵn sàng offline. An toàn khi gọi nhiều lần.
 */
export async function prefetchPack(pack: string, dialect: Dialect): Promise<number> {
  try {
    const id = `${pack}-${dialect}`;
    const manifest = await readPack('audio', id);
    if (!manifest) return 0;
    const { cache, files, base } = manifest;
    // Chỉ nhận khóa SHA-256; không cần kéo thư viện schema vào bài học.
    const items = audioItems(files);
    packs.set(id, { dialect, items });
    if (!cache) return 0;
    let ready = 0;
    for (const key of new Set(Object.values(items))) {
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

/** Khóa tệp dựng sẵn của `text` trong các gói đã nạp cho miền `dialect` */
export function findAudioKey(text: string, dialect: Dialect): string | undefined {
  const t = normalizeText(text);
  for (const p of packs.values()) if (p.dialect === dialect && p.items[t]) return p.items[t];
  return undefined;
}

let current: HTMLAudioElement | undefined;
/** Giữ "đang phát âm bài học" với điều phối âm thanh (nhạc nền tự dừng). */
let release: (() => void) | undefined;

function endHold(): void {
  release?.();
  release = undefined;
}

// Chỉ nút nghe thay tranh truyền tín hiệu: không dùng URL chưa kiểm tra hoặc giọng máy.
async function playFile(key: string | undefined, rate: number, signal?: AbortSignal, verifyPicture?: boolean): Promise<boolean> {
  if (!key || signal?.aborted) return false;
  try {
    const { url, cached } = await audioFile(key);
    if (verifyPicture && (!cached?.ok || Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', await cached.clone().arrayBuffer())),
      n => n.toString(16).padStart(2, '0'),
    ).join('') !== key)) return false;
    const blob = await cached?.blob();
    if (signal?.aborted) return false;
    return await playSource(blob ?? url, rate, signal);
  } catch {
    return false;
  }
}

async function playPreview(load: PreviewAudio, text: string, dialect: Dialect, rate: number, signal?: AbortSignal) {
  try {
    const blob = await load(normalizeText(text), dialect, signal);
    return blob && !signal?.aborted && previewAudio === load ? await playSource(blob, rate, signal) : false;
  } catch {
    return false;
  }
}

async function playSource(source: string | Blob, rate: number, signal?: AbortSignal): Promise<boolean> {
  const src = typeof source === 'string' ? source : URL.createObjectURL(source);
  try {
    current?.pause();
    endHold();
    const audio = new Audio(src);
    // trình duyệt giữ cao độ khi đổi tốc độ (mặc định đã bật; đặt rõ để thanh điệu không bị méo)
    audio.preservesPitch = true;
    audio.playbackRate = rate;
    current = audio;
    const mine = acquireAudio('lesson-audio');
    release = mine;
    let abort!: () => void;
    try {
      await new Promise<void>((resolve, reject) => {
        abort = () => { audio.pause(); reject(); };
        signal?.addEventListener('abort', abort);
        audio.onended = () => resolve();
        audio.onerror = reject;
        audio.play().catch(reject);
      });
    } finally {
      signal?.removeEventListener('abort', abort);
      mine();
      if (release === mine) release = undefined;
    }
    return true;
  } catch {
    return false;
  } finally {
    if (typeof source !== 'string') URL.revokeObjectURL(src);
  }
}

/** Riêng tranh Nhập môn: chỉ nghe tệp đã tải, khớp khóa của gói miền người học chọn. */
export function playIntroPicture(
  text: string,
  signal: AbortSignal,
  dialect: Dialect = learnerStore.getState().preferences.dialect,
): Promise<boolean> {
  if (previewAudio) return playPreview(previewAudio, text, dialect, 1, signal);
  return playFile(findAudioKey(text, dialect), 1, signal, true);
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
export async function playText(text: string, dialect: Dialect = learnerStore.getState().preferences.dialect, opts: PlayOptions = {}): Promise<boolean> {
  const { signal } = opts;
  const slow = opts.slow ? SLOW_RATE : 1;
  if (previewAudio && await playPreview(previewAudio, text, dialect, slow, signal)) return true;
  const key = findAudioKey(text, dialect);
  if (await playFile(key, slow, signal)) return true;
  if (signal?.aborted) return false;
  const common = await commonAudioKey(text, dialect);
  if (common !== key && await playFile(common, slow, signal)) return true;
  if (opts.exact || signal?.aborted) return false;
  try {
    await getDeviceSpeech().speak(text, { rate: speechRate(0.85 * slow) });
    return true;
  } catch {
    return false;
  }
}

/** Dừng âm thanh đang phát (rời bài truyện giữa chừng) */
export function stopPlayback(): void {
  current?.pause();
  current = undefined;
  endHold();
  void getDeviceSpeech()
    .stop()
    .catch(() => undefined);
}

/** chỉ cho test */
export function _resetPacks(): void {
  packs.clear();
  commonPacks.clear();
}
