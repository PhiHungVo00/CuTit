import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyBaseLogger, FastifyRequest } from 'fastify';
import type { ContentImportFormat } from '@vietlearning/contracts/api/content-import';
import { BlobTooLargeError } from '../../blob/BlobStore.js';
import { CONTENT_LIMITS } from '../limits.js';
import { importByteLimit } from './types.js';

const DISCARD_MAX_BYTES = 8 * 1024 * 1024;

/** Cùng một bộ đếm cho lượt nhập mới và thử lại, trên một instance Gateway. */
export function createImportUploadLimiter() {
  const active = new Map<string, number>();
  let total = 0;
  return {
    tryAcquire(userId: string): (() => void) | null {
      const own = active.get(userId) ?? 0;
      if (own >= CONTENT_LIMITS.importPendingPerEditor || total >= CONTENT_LIMITS.importPendingTotal) return null;
      active.set(userId, own + 1);
      total += 1;
      let held = true;
      return () => {
        if (!held) return;
        held = false;
        total -= 1;
        const next = (active.get(userId) ?? 1) - 1;
        if (next > 0) active.set(userId, next);
        else active.delete(userId);
      };
    },
  };
}
export type ImportUploadLimiter = ReturnType<typeof createImportUploadLimiter>;

/** Đọc bỏ thân còn lại có giới hạn để phản hồi 429 trước khi TCP bị reset. */
export function discardImportRest(req: FastifyRequest): void {
  const raw = req.raw;
  if (raw.readableEnded || raw.destroyed) return;
  raw.unpipe();
  let n = 0;
  raw.on('data', (c: Buffer) => {
    n += c.length;
    if (n > DISCARD_MAX_BYTES) raw.destroy();
  });
  raw.resume();
}

/** Nhận tệp vào bộ đệm có giới hạn ngoài mọi giao dịch/khóa kho. Dọn cả khi stream lỗi. */
export function createImportUploadStage() {
  let tempDir: string | undefined;
  return {
    async stage(file: Readable & { truncated?: boolean }, id: string, format: ContentImportFormat) {
      const fileLimit = importByteLimit(format);
      tempDir = await mkdtemp(join(tmpdir(), 'cutit-import-'));
      const tempFile = join(tempDir, `${id}.${format}`);
      let bytes = 0;
      const limiter = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          bytes += chunk.length;
          if (bytes > fileLimit) cb(new BlobTooLargeError(fileLimit));
          else cb(null, chunk);
        },
      });
      await pipeline(file, limiter, createWriteStream(tempFile, { flags: 'wx', mode: 0o600 }));
      if (file.truncated) throw new BlobTooLargeError(fileLimit);
      return { tempFile, bytes, fileLimit };
    },
    async cleanup(log: FastifyBaseLogger, jobId: string) {
      if (!tempDir) return;
      await rm(tempDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }).catch(() => {
        log.warn({ jobId }, 'content import temp cleanup failed');
      });
    },
  };
}
