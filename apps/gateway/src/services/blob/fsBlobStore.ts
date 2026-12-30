import { createWriteStream } from 'node:fs';
import { mkdir, open, readdir, realpath, rename, rmdir, stat, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { BLOB_CONTENT_TYPES, BlobKeyError, BlobTooLargeError, blobKeyExtension, type BlobStore } from './BlobStore.js';

/**
 * Kho tệp trên đĩa (dev/test; `BLOB_DIR`, mặc định ngoài repo). Tham khảo: mẫu "ghi vào tệp tạm cùng ổ đĩa rồi rename
 * nguyên tử" là kỹ thuật chuẩn (không chép mã ngoài).
 *
 * An toàn:
 * - Khóa chỉ gồm các đoạn `[A-Za-z0-9_-]` ngăn bằng `/`, đoạn cuối có đuôi trong danh sách => không `..`, không tuyệt đối,
 *   không `\`, không byte rỗng; sau đó còn kiểm đường dẫn đã resolve nằm TRONG thư mục gốc (hai lớp).
 * - Ghi vào `.tmp/<uuid>` rồi rename: người đọc không bao giờ thấy tệp dở; lỗi/đứt luồng/quá cỡ thì xóa tệp tạm.
 */
const TTL_MS = 60_000;

export class FsBlobStore implements BlobStore {
  private readonly root: string;
  private cache: { prefix: string; value: number; at: number } | null = null;
  private revision = 0;

  constructor(dir: string) {
    this.root = resolve(dir);
  }

  /** Khóa → đường dẫn tuyệt đối trong thư mục gốc; khóa lạ => BlobKeyError */
  private path(key: string): string {
    blobKeyExtension(key);
    const abs = resolve(this.root, key);
    if (!abs.startsWith(this.root + sep)) throw new BlobKeyError(key);
    return abs;
  }

  /** Đường đi dưới thư mục gốc không được qua liên kết tượng trưng. Chưa tồn tại => false. */
  private async unlinked(abs: string): Promise<boolean> {
    try {
      const [real, root] = await Promise.all([realpath(abs), realpath(this.root)]);
      return real === join(root, relative(this.root, abs));
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'ELOOP') return false;
      throw err;
    }
  }

  async put(key: string, src: Readable, o: { contentType: string; maxBytes: number }): Promise<{ bytes: number }> {
    const dest = this.path(key);
    const tmpDir = join(this.root, '.tmp');
    await mkdir(tmpDir, { recursive: true });
    const tmp = join(tmpDir, randomUUID());
    let bytes = 0;
    const limiter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        bytes += chunk.length;
        if (bytes > o.maxBytes) cb(new BlobTooLargeError(o.maxBytes));
        else cb(null, chunk);
      }
    });
    try {
      await pipeline(src, limiter, createWriteStream(tmp, { flags: 'wx', mode: 0o600 }));
      await mkdir(dirname(dest), { recursive: true });
      if (!(await this.unlinked(dirname(dest)))) throw new BlobKeyError(key);
      await rename(tmp, dest);
    } catch (err) {
      await unlink(tmp).catch(() => undefined);
      throw err;
    }
    this.revision++;
    if (this.cache && key.startsWith(this.cache.prefix)) this.cache = null;
    return { bytes };
  }

  async get(key: string, range?: { start: number; end?: number }) {
    const abs = this.path(key);
    if (!(await this.unlinked(abs))) return null;
    // Mở trước và lấy metadata từ cùng handle để luồng đọc không phải mở lại đường dẫn sau khi tệp bị xóa.
    const file = await open(abs, 'r').catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT' || err.code === 'EISDIR') return null;
      throw err;
    });
    if (!file) return null;
    try {
      const info = await file.stat();
      if (!info.isFile()) {
        await file.close();
        return null;
      }
      const ext = abs.slice(abs.lastIndexOf('.') + 1);
      return { stream: file.createReadStream(range), bytes: info.size, contentType: BLOB_CONTENT_TYPES[ext] };
    } catch (err) {
      await file.close().catch(() => undefined);
      throw err;
    }
  }

  async exists(key: string): Promise<boolean> {
    const abs = this.path(key);
    return (await this.unlinked(abs)) && (await this.fileStat(abs)) !== null;
  }

  private async fileStat(file: string) {
    try {
      const info = await stat(file);
      return info.isFile() ? info : null;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    const abs = this.path(key);
    if (!(await this.unlinked(dirname(abs)))) return;
    try {
      await unlink(abs);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw err;
    }
    this.revision++;
    if (this.cache && key.startsWith(this.cache.prefix)) this.cache = null;
    await rmdir(dirname(abs)).catch(() => undefined); // dọn thư mục góp ý rỗng; còn tệp khác thì rmdir tự từ chối
  }

  async sweepTemp(olderThanMs: number, now: Date): Promise<number> {
    const tmpDir = join(this.root, '.tmp');
    let names: string[];
    try {
      names = await readdir(tmpDir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return 0;
      throw err;
    }
    let n = 0;
    for (const name of names) {
      const p = join(tmpDir, name);
      try {
        const st = await stat(p);
        if (st.isFile() && now.getTime() - st.mtimeMs > olderThanMs) {
          await unlink(p);
          n++;
        }
      } catch {
        /* tệp vừa được rename/xóa bởi lần ghi khác: bỏ qua */
      }
    }
    return n;
  }

  async totalBytes(prefix = '', { fresh = false } = {}): Promise<number> {
    const now = Date.now();
    if (!fresh && this.cache?.prefix === prefix && now - this.cache.at < TTL_MS) return this.cache.value;
    const revision = this.revision;
    let value = 0;
    for await (const entry of this.walk(this.root, '', prefix)) value += entry.bytes;
    if (this.revision === revision) this.cache = { prefix, value, at: now };
    return value;
  }

  async *listKeys(prefix: string): AsyncGenerator<string> {
    for await (const entry of this.walk(this.root, '', prefix)) yield entry.key;
  }

  private async *walk(dir: string, parent: string, prefix: string): AsyncGenerator<{ key: string; bytes: number }> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw err;
    }
    for (const e of entries) {
      if (e.name === '.tmp' && !parent) continue;
      const key = parent + e.name;
      if (e.isDirectory()) {
        const nested = `${key}/`;
        if (nested.startsWith(prefix) || prefix.startsWith(nested)) yield* this.walk(join(dir, e.name), nested, prefix);
      } else if (e.isFile() && key.startsWith(prefix)) {
        const info = await this.fileStat(join(dir, e.name));
        if (info) yield { key, bytes: info.size };
      }
    }
  }
}
