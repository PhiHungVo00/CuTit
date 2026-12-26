import type { Readable } from 'node:stream';

/**
 * Kho tệp (Nguyên tắc 4: năng lực trừu tượng). Đổi ruột bằng BLOB_PROVIDER (`fs` | `r2`), code gọi không biết ruột.
 * Khóa do SERVER sinh (`feedback/<feedbackId>/<uuid>.<ext>`), không bao giờ chứa tên tệp của người dùng.
 */
export interface BlobStore {
  /** Ghi thẳng dòng chảy (không đọc hết vào RAM). Quá `maxBytes` => ném BlobTooLargeError và KHÔNG để lại gì. */
  put(key: string, src: Readable, o: { contentType: string; maxBytes: number }): Promise<{ bytes: number }>;
  /** `bytes` = cỡ CẢ tệp (kể cả khi lấy một đoạn). Không có tệp => null. */
  get(key: string, range?: { start: number; end?: number }): Promise<{ stream: Readable; bytes: number; contentType: string } | null>;
  exists(key: string): Promise<boolean>;
  /** Xóa tệp; tệp không tồn tại thì KHÔNG lỗi (idempotent, để thử lại an toàn). */
  delete(key: string): Promise<void>;
  /** Tổng số byte của các khóa bắt đầu bằng prefix; bỏ qua prefix để tính cả kho. */
  totalBytes(prefix?: string, options?: { fresh: boolean }): Promise<number>;
  /** Liệt kê khóa để đối chiếu với dữ liệu đã chốt trong DB. */
  listKeys?(prefix: string): AsyncIterable<string>;
  /** Tùy chọn: dọn tệp tạm bị bỏ lại (tiến trình chết giữa lúc ghi) cũ hơn `olderThanMs` so với `now`. Trả số tệp đã dọn. */
  sweepTemp?(olderThanMs: number, now: Date): Promise<number>;
}

/** Lỗi có mã máy đọc được, khớp bộ xử lý lỗi của app.ts (statusCode + code) */
export class BlobError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'BlobError';
  }
}

export class BlobTooLargeError extends BlobError {
  constructor(maxBytes: number) {
    super(413, 'file_too_large', `Tệp vượt quá ${maxBytes} byte`);
  }
}

export class BlobKeyError extends BlobError {
  constructor(key: string) {
    super(500, 'invalid_blob_key', `Khóa tệp không hợp lệ: ${JSON.stringify(key).slice(0, 80)}`);
  }
}

export const BLOB_CONTENT_TYPES: Readonly<Record<string, string>> = {
  webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  weba: 'audio/webm', ogg: 'audio/ogg', m4a: 'audio/mp4',
  json: 'application/json', wav: 'audio/wav', svg: 'image/svg+xml',
  csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zip: 'application/zip',
  // Tệp nguồn tạm của nhập tài liệu qua AI (Task 15), chỉ nằm ở content/import/ và bị xóa sau khi đọc
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pdf: 'application/pdf', txt: 'text/plain; charset=utf-8'
};

/** Dùng cùng một định dạng khóa cho kho đĩa và kho S3. */
export function blobKeyExtension(key: string): string {
  const match = /^(?:[A-Za-z0-9_-]{1,80}\/)+[A-Za-z0-9_-]{1,80}\.([a-z0-9]+)$/.exec(key);
  if (!match || !Object.hasOwn(BLOB_CONTENT_TYPES, match[1])) throw new BlobKeyError(key);
  return match[1];
}

/** Tác vụ dọn góp ý và chat chỉ được xóa tệp trong hai vùng này. */
export function assertPurgeable(key: string): void {
  if (!key.startsWith('feedback/') && !key.startsWith('chat/')) throw new BlobKeyError(key);
  blobKeyExtension(key);
}
