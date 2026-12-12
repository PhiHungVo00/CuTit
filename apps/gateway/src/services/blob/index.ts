import type { GatewayConfig } from '../../config.js';
import { S3Client } from '@aws-sdk/client-s3';
import type { BlobStore } from './BlobStore.js';
import { FsBlobStore } from './fsBlobStore.js';
import { R2BlobStore } from './r2BlobStore.js';

export type { BlobStore } from './BlobStore.js';
export { assertPurgeable, BlobError, BlobKeyError, BlobTooLargeError } from './BlobStore.js';

/** Chọn ruột kho tệp theo cấu hình BLOB_PROVIDER. */
export function createBlobStore(config: Pick<GatewayConfig, 'BLOB_PROVIDER' | 'BLOB_DIR' | 'R2_ACCOUNT_ID' | 'R2_ACCESS_KEY_ID' | 'R2_SECRET_ACCESS_KEY' | 'R2_BUCKET'>): BlobStore {
  if (config.BLOB_PROVIDER === 'fs') return new FsBlobStore(config.BLOB_DIR);
  const { R2_ACCOUNT_ID: accountId, R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey, R2_BUCKET: bucket } = config;
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) throw new Error('Thiếu cấu hình BLOB_PROVIDER=r2');
  const client = new S3Client({
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    region: 'auto',
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED'
  });
  return new R2BlobStore(client, bucket);
}
