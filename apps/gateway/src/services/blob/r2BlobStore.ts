import { Readable } from 'node:stream';
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, type S3Client } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { BLOB_CONTENT_TYPES, BlobTooLargeError, blobKeyExtension, type BlobStore } from './BlobStore.js';

function isMissing(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === 'NoSuchKey' || error.name === 'NotFound';
}

export class R2BlobStore implements BlobStore {
  private usage?: { prefix: string; expiresAt: number; bytes: Promise<number> };

  constructor(private readonly client: S3Client, private readonly bucket: string) {}

  async put(key: string, src: Readable, { contentType, maxBytes }: { contentType: string; maxBytes: number }): Promise<{ bytes: number }> {
    blobKeyExtension(key);
    let bytes = 0;
    async function* limited() {
      for await (const chunk of src) {
        const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        bytes += data.byteLength;
        if (bytes > maxBytes) throw new BlobTooLargeError(maxBytes);
        yield data;
      }
    }
    const body = Readable.from(limited(), { objectMode: false });
    try {
      // Khi luồng lỗi, Upload đợi các phần đang gửi rồi xóa multipart chưa chốt.
      // Object đã có ở cùng khóa chỉ bị thay thế khi phiên tải lên mới hoàn tất.
      await new Upload({
        client: this.client,
        params: { Bucket: this.bucket, Key: key, Body: body, ContentType: contentType },
        queueSize: 1,
        leavePartsOnError: false
      }).done();
      this.invalidateUsage(key);
      return { bytes };
    } finally {
      body.destroy();
      src.destroy();
    }
  }

  async exists(key: string): Promise<boolean> {
    blobKeyExtension(key);
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return true;
    } catch (err) {
      if (isMissing(err)) return false;
      throw err;
    }
  }

  async get(key: string, range?: { start: number; end?: number }) {
    const extension = blobKeyExtension(key);
    const input = { Bucket: this.bucket, Key: key, Range: range && `bytes=${range.start}-${range.end ?? ''}` };
    try {
      const object = await this.client.send(new GetObjectCommand(input));
      if (!(object.Body instanceof Readable)) throw new Error('R2 không trả về luồng đọc tệp');
      const total = object.ContentRange?.match(/\/(\d+)$/)?.[1];
      const bytes = total === undefined ? object.ContentLength : Number(total);
      if (bytes === undefined || (range && total === undefined)) {
        object.Body.destroy();
        throw new Error('R2 không trả về kích thước tệp');
      }
      return { stream: object.Body, bytes, contentType: object.ContentType ?? BLOB_CONTENT_TYPES[extension] };
    } catch (err) {
      if (isMissing(err)) return null;
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    blobKeyExtension(key);
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
    this.invalidateUsage(key);
  }

  private invalidateUsage(key: string): void {
    if (this.usage && key.startsWith(this.usage.prefix)) this.usage = undefined;
  }

  totalBytes(prefix = '', { fresh = false } = {}): Promise<number> {
    if (fresh) return this.listBytes(prefix);
    // Góp ý kiểm trần ở mỗi chunk. Dùng chung một lần liệt kê giữa các chunk và các lượt đang tải.
    const now = Date.now();
    if (this.usage?.prefix === prefix && this.usage.expiresAt > now) return this.usage.bytes;
    const usage = { prefix, expiresAt: now + 60_000, bytes: this.listBytes(prefix) };
    this.usage = usage;
    void usage.bytes.catch(() => {
      if (this.usage === usage) this.usage = undefined;
    });
    return usage.bytes;
  }

  private async listBytes(prefix: string): Promise<number> {
    let total = 0;
    for await (const item of this.list(prefix)) total += item.Size ?? 0;
    return total;
  }

  async *listKeys(prefix: string): AsyncGenerator<string> {
    for await (const item of this.list(prefix)) {
      if (item.Key) yield item.Key;
    }
  }

  private async *list(prefix: string) {
    let token: string | undefined;
    do {
      const page = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }));
      yield* page.Contents ?? [];
      if (page.IsTruncated && (!page.NextContinuationToken || page.NextContinuationToken === token)) {
        throw new Error('R2 không trả về mã trang kế tiếp');
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
  }
}
