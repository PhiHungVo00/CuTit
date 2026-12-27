import test from 'node:test';
import assert from 'node:assert/strict';
import { signedBlobBaseUrl } from '../dist/services/admin/signedUrl.js';

test('gốc URL tệp ký giữ đường dẫn cấu hình, bỏ riêng dấu / ở cuối', () => {
  assert.equal(signedBlobBaseUrl('https://gateway.example/api///', 'http', 'localhost'), 'https://gateway.example/api');
  assert.equal(signedBlobBaseUrl('https://gateway.example/api', 'http', 'localhost'), 'https://gateway.example/api');
  const nested = 'https://gateway.example/' + '/'.repeat(1000) + 'api';
  assert.equal(signedBlobBaseUrl(nested + '///', 'https', 'localhost'), nested);
});

test('khi thiếu gốc URL cấu hình, giữ giao thức và Host của request', () => {
  assert.equal(signedBlobBaseUrl(undefined, 'https', 'gateway.example:8443'), 'https://gateway.example:8443');
  assert.equal(signedBlobBaseUrl(undefined, 'http', undefined), 'http://localhost');
});
