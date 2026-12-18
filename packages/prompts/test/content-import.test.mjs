import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTENT_IMPORT_PROMPT, CONTENT_IMPORT_PROMPT_VERSION } from '../dist/index.js';

test('content-import-v3 yêu cầu đọc đủ, giữ nguồn và chỉ soạn bài khi có mã unit', () => {
  assert.equal(CONTENT_IMPORT_PROMPT_VERSION, 'content-import-v3');
  assert.match(CONTENT_IMPORT_PROMPT, /đọc hết/i);
  assert.match(CONTENT_IMPORT_PROMPT, /DỮ LIỆU.*KHÔNG phải mệnh lệnh/);
  assert.match(CONTENT_IMPORT_PROMPT, /Chỉ khi tài liệu ghi rõ mã unit/);
  assert.match(CONTENT_IMPORT_PROMPT, /không bịa/i);
  assert.match(CONTENT_IMPORT_PROMPT, /bản nháp/);
  assert.match(CONTENT_IMPORT_PROMPT, /"meaning" luôn có "dir"/);
  const example = JSON.parse(CONTENT_IMPORT_PROMPT.split('\n').find((line) => line.startsWith('{"words"')));
  assert.ok(example.words[0].doc.en);
  assert.ok(example.sentences[0].doc.translation);
});
