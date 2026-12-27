/**
 * Phát âm thanh khóa học (GĐ2, D9): ưu tiên tệp dựng sẵn theo miền (giọng Bắc/Trung/Nam), thiếu thì dùng TTS
 * của máy (một giọng chung). Gói tải theo unit vào Cache Storage => học offline vẫn nghe được.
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
  signal?: AbortSignal;
}

interface Pack {
  dialect: Dialect;
  items: Record<string, string>;
}

const packs = new Map<string, Pack>();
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
  const loaded = findAudioKey(text, dialect);
  if (loaded) return loaded;
  const cache = await openPackCache('audio');
  if (!cache) return;
  const prefix = `${await packBaseUrl()}/audio/packs/`;
  const suffix = `-${dialect}.json`;
  for (const request of await cache.keys()) {
    if (!request.url.startsWith(prefix) || !request.url.endsWith(suffix) || request.url === `${prefix}chung${suffix}`) continue;
    const manifest = await cache.match(request);
    const key = (await manifest?.json())?.items?.[normalizeText(text)];
    if (typeof key === 'string' && KEY_RE.test(key)) return key;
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
    const { cache, files } = manifest;
    // Chỉ nhận khóa SHA-256; không cần kéo thư viện schema vào bài học.
    const items = audioItems(files);
    packs.set(id, { dialect, items });
    if (!cache) return 0;
    const base = await packBaseUrl();
    let ready = 0;
    for (const key of new Set(Object.values(items))) {
      const fileUrl = `${base}/audio/${key}.wav`;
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

let current: HTMLAudioElement | null = null;
/** Giữ "đang phát âm bài học" với điều phối âm thanh (nhạc nền tự dừng). */
let release: (() => void) | null = null;

function endHold(): void {
  release?.();
  release = null;
}

// Chỉ nút nghe thay tranh truyền tín hiệu: không dùng URL chưa kiểm tra hoặc giọng máy.
async function playFile(key: string, rate: number, picture?: AbortSignal, signal = picture): Promise<boolean> {
  try {
    const { url, cached } = await audioFile(key);
    if (picture) {
      if (!cached?.ok || picture.aborted) return false;
      const digest = await crypto.subtle.digest('SHA-256', await cached.clone().arrayBuffer());
      if (Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('') !== key) return false;
    }
    const blob = await cached?.blob();
    if (signal?.aborted) return false;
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
    let abort: (() => void) | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        abort = () => { audio.pause(); reject(); };
        signal?.addEventListener('abort', abort);
        audio.onended = () => resolve();
        audio.onerror = () => reject(new Error('audio'));
        audio.play().catch(reject);
      });
    } finally {
      if (abort) signal?.removeEventListener('abort', abort);
      mine();
      if (release === mine) release = null;
      if (cached) URL.revokeObjectURL(src);
    }
    return true;
  } catch {
    return false;
  }
}

/** Riêng tranh Nhập môn: chỉ nghe tệp đã tải, khớp khóa của gói miền người học chọn. */
export async function playIntroPicture(
  text: string,
  signal: AbortSignal,
  dialect: Dialect = learnerStore.getState().preferences.dialect,
): Promise<boolean> {
  const key = findAudioKey(text, dialect);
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
  const { signal } = opts;
  if (signal?.aborted) return;
  const slow = opts.slow ? SLOW_RATE : 1;
  const key = findAudioKey(text, dialect);
  if (key && (await playFile(key, slow, undefined, signal))) return;
  if (signal?.aborted) return;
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
