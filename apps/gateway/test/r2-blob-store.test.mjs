import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import {
  AbortMultipartUploadCommand, CreateMultipartUploadCommand, CompleteMultipartUploadCommand,
  DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client, UploadPartCommand
} from '@aws-sdk/client-s3';
import * as r2 from '../dist/services/blob/r2BlobStore.js';

const KEY = 'content/audio/test.wav';
const missing = () => Object.assign(new Error('missing'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } });

function mockS3(t, send) {
  const client = new S3Client({
    endpoint: 'https://r2.example.invalid',
    region: 'auto',
    requestChecksumCalculation: 'WHEN_REQUIRED'
  });
  t.mock.method(client, 'send', send);
  return client;
}

test('R2 BlobStore: put, HEAD, range, ListObjectsV2 nhiều trang và delete qua S3 giả', async (t) => {
  const objects = new Map([['feedback/a/x.png', { body: Buffer.alloc(50) }]]);
  const calls = [];
  const client = mockS3(t, async (command) => {
    const { Bucket, Key, Body, Range, ContentType, Prefix, ContinuationToken } = command.input;
    assert.equal(Bucket, 'test-bucket');
    calls.push(command);
    const object = objects.get(Key);
    switch (true) {
      case command instanceof PutObjectCommand:
        objects.set(Key, { body: Buffer.from(Body), contentType: ContentType });
        return {};
      case command instanceof HeadObjectCommand:
        if (!object) throw missing();
        return { ContentLength: object.body.length };
      case command instanceof GetObjectCommand:
        if (!object) throw missing();
        assert.equal(Range, 'bytes=2-4');
        return { Body: Readable.from([object.body.subarray(2, 5)]), ContentType: object.contentType, ContentRange: 'bytes 2-4/6', ContentLength: 3 };
      case command instanceof ListObjectsV2Command: {
        assert.equal(Prefix, 'content/');
        if (!ContinuationToken) return { IsTruncated: true, NextContinuationToken: 'next', Contents: [{ Size: 2 }] };
        assert.equal(ContinuationToken, 'next');
        return { Contents: objects.has(KEY) ? [{ Size: objects.get(KEY).body.length }] : [] };
      }
      case command instanceof DeleteObjectCommand:
        objects.delete(Key);
        return {};
      default:
        throw new Error(`Lệnh S3 ngoài dự kiến: ${command.constructor.name}`);
    }
  });
  const store = new r2.R2BlobStore(client, 'test-bucket');
  assert.equal(await store.exists(KEY), false);
  assert.deepEqual(await store.put(KEY, Readable.from([Buffer.from('123456')]), { contentType: 'audio/wav', maxBytes: 6 }), { bytes: 6 });
  assert.equal(await store.exists(KEY), true);
  const partial = await store.get(KEY, { start: 2, end: 4 });
  assert.equal((await buffer(partial.stream)).toString(), '345');
  assert.equal(partial.bytes, 6);
  assert.equal(partial.contentType, 'audio/wav');
  assert.equal(await store.totalBytes('content/'), 8);
  assert.equal(await store.totalBytes('content/'), 8);
  assert.equal(calls.filter((command) => command instanceof ListObjectsV2Command).length, 2);
  await store.delete(KEY);
  await store.delete(KEY);
  assert.equal(await store.get(KEY), null);
  assert.equal(await store.totalBytes('content/'), 2);
});

test('R2 hủy multipart khi quá cỡ và giữ object đã có tại cùng khóa', { timeout: 3000 }, async (t) => {
  const calls = [];
  const firstPart = Promise.withResolvers();
  const client = mockS3(t, async (command) => {
    calls.push(command);
    assert.equal(command.input.Key, KEY);
    if (command instanceof CreateMultipartUploadCommand) return { UploadId: 'test-upload' };
    if (command instanceof UploadPartCommand) {
      firstPart.resolve();
      return { ETag: 'test-etag' };
    }
    if (command instanceof AbortMultipartUploadCommand) return {};
    throw new Error(`Lệnh S3 ngoài dự kiến: ${command.constructor.name}`);
  });
  const store = new r2.R2BlobStore(client, 'test-bucket');
  const partSize = 5 * 1024 * 1024;
  async function* oversized() {
    yield Buffer.alloc(partSize + 1);
    await firstPart.promise;
    yield Buffer.alloc(1);
  }
  const src = Readable.from(oversized());
  await assert.rejects(() => store.put(KEY, src, { contentType: 'audio/wav', maxBytes: partSize + 1 }), { code: 'file_too_large' });
  assert.ok(calls.some((command) => command instanceof AbortMultipartUploadCommand));
  assert.ok(!calls.some((command) => command instanceof CompleteMultipartUploadCommand || command instanceof DeleteObjectCommand));
});
