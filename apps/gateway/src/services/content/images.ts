import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { MediaAsset } from '@vietlearning/contracts/course';
import type { BlobStore } from '../blob/BlobStore.js';
import { sniffMedia } from '../feedback/fileSniff.js';
import { CONTENT_LIMITS, contentBytesRemaining } from './limits.js';
import { fold, WorkflowError } from './workflow.js';

type FluentIndexItem = { fluentName: string; file: string; keywords: string[] };
const dataDir = new URL('../../../data/', import.meta.url);
let index: Promise<FluentIndexItem[]> | undefined;
const catalog = () => index ??= readFile(new URL('fluent-index.json', dataDir), 'utf8')
  .then((json) => JSON.parse(json) as FluentIndexItem[]);

export async function searchFluent(q: string) {
  const terms = fold(q).split(/\s+/);
  const entries = await catalog();
  return entries.filter(({ fluentName, keywords }) => {
    const haystack = fold([fluentName, ...keywords].join(' '));
    return terms.every((term) => haystack.includes(term));
  }).slice(0, 50).map(({ fluentName }) => ({ fluentName }));
}

/** Chỉ đọc đường dẫn từ chỉ mục được đóng gói cùng Gateway. */
export async function readFluent(fluentName: string) {
  const item = (await catalog()).find((entry) => entry.fluentName === fluentName);
  if (!item) throw new WorkflowError(404, 'not_found');
  const path = item.file.split('/').map(encodeURIComponent).join('/');
  return readFile(new URL(`fluent/${path}`, dataDir));
}

export async function fluentImage(fluentName: string, alt: Pick<MediaAsset, 'altVi' | 'altEn'>) {
  const bytes = await readFluent(fluentName);
  const doc: ImageDraft = { ...alt, fluentName, kind: 'image', source: 'fluent', license: 'MIT', credit: 'Microsoft Fluent Emoji' };
  return { bytes, doc };
}

export async function normalizeImage(bytes: Buffer) {
  if (bytes.length > CONTENT_LIMITS.imageBytes) throw new WorkflowError(413, 'image_too_large');
  if (sniffMedia(bytes)?.media !== 'image') throw new WorkflowError(415, 'unsupported_image');
  const { default: sharp } = await import('sharp');
  try {
    return await sharp(bytes, { limitInputPixels: CONTENT_LIMITS.imagePixels })
      .rotate()
      .resize({ width: 256, height: 256, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw new WorkflowError(422, 'invalid_image');
  }
}

export type ImageDraft = Omit<MediaAsset, 'id' | 'reviewed' | 'file'>;

export const imageFileName = (bytes: Buffer, ext: 'svg' | 'webp') =>
  `${createHash('sha256').update(bytes).digest('hex')}.${ext}`;

export { IMAGE_FILE_RE, bundledMediaFiles, hasMediaFile, mediaFileExists, readMediaFile } from './mediaFiles.js';

export async function storeImage(blob: BlobStore, bytes: Buffer, ext: 'svg' | 'webp', capBytes: number) {
  const file = imageFileName(bytes, ext);
  const key = `content/media/${file}`;
  if (!(await blob.exists(key))) {
    if (bytes.length > await contentBytesRemaining(blob, capBytes)) throw new WorkflowError(413, 'content_storage_full');
    await blob.put(key, Readable.from(bytes), { contentType: `image/${ext === 'svg' ? 'svg+xml' : ext}`, maxBytes: bytes.length });
  }
  return file;
}
